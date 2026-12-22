import { db, EMPTY_AREA } from './db.ts';
import { visibleOrg } from './demo.ts';

/** Una fila del Excel ya leída por el navegador (todos los valores como texto). */
export type ImportRow = {
  row: number; // número de fila en el Excel, para los mensajes
  area: string;
  parent: string;
  name: string;
  position: string;
  is_head: string;
  aside: string;
  has_people: string;
  phone: string;
  extension: string;
  email: string;
  reports_to: string;
  color: string;
};

export type ImportResult = {
  areasCreated: number;
  areasUpdated: number;
  peopleCreated: number;
  peopleUpdated: number;
  placements: number; // apariciones de una persona en otra área
  rowsRead: number;
  warnings: string[];
  errors: string[];
};

const PALETTE = ['#2f5d46', '#4f6d8a', '#a07d45', '#8a4b3c', '#5b6b3a', '#3e7c7b', '#6b4e71', '#9a6a3a', '#38506b', '#7a3e4d', '#5a7a63', '#5d6670'];
const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Columna "Responsable": Sí/Jefe/Gerente/Director/Presidente (también en femenino). Vacío o "No" = no es responsable. */
const TITLE_WORDS: Record<string, string> = {
  si: 'jefe', x: 'jefe', '1': 'jefe', true: 'jefe', verdadero: 'jefe', yes: 'jefe',
  jefe: 'jefe', jefa: 'jefe', 'jefe de area': 'jefe', 'jefa de area': 'jefe', responsable: 'jefe',
  gerente: 'gerente', gerenta: 'gerente', director: 'director', directora: 'director',
  presidente: 'presidente', presidenta: 'presidente',
};
const headOf = (s: string) => TITLE_WORDS[key(s)] ?? '';
const yes = (s: string) => headOf(s) !== '';
const str = (v: unknown, max: number) => (v == null ? '' : String(v).trim().slice(0, max));

class Rollback extends Error {}

/**
 * Importa áreas y personas. Con `dryRun` hace todo dentro de una transacción
 * y la deshace al final, para mostrar una vista previa exacta.
 */
export function runImport(rawRows: unknown, mode: 'merge' | 'replace', dryRun: boolean, columns?: unknown): ImportResult {
  // Columnas que vienen en el archivo (si no se indica, se asume que todas)
  const has = (c: string) => !Array.isArray(columns) || columns.includes(c);
  const res: ImportResult = { areasCreated: 0, areasUpdated: 0, peopleCreated: 0, peopleUpdated: 0, placements: 0, rowsRead: 0, warnings: [], errors: [] };
  if (!Array.isArray(rawRows)) {
    res.errors.push('El archivo no tiene filas válidas.');
    return res;
  }
  if (rawRows.length > 20000) {
    res.errors.push('El archivo tiene demasiadas filas (máximo 20 000).');
    return res;
  }

  const rows: ImportRow[] = rawRows.map((r: any, i) => ({
    row: Number(r?.row) || i + 2,
    area: str(r?.area, 120),
    parent: str(r?.parent, 120),
    name: str(r?.name, 120),
    position: str(r?.position, 160),
    is_head: str(r?.is_head, 20),
    phone: str(r?.phone, 40),
    extension: str(r?.extension, 20),
    email: str(r?.email, 160),
    reports_to: str(r?.reports_to, 160),
    color: str(r?.color, 20),
    aside: str(r?.aside, 10),
    has_people: str(r?.has_people, 10),
  })).filter((r) => Object.entries(r).some(([k, v]) => k !== 'row' && v));
  res.rowsRead = rows.length;

  // ---------- validación de filas (errores que impiden importar)
  for (const r of rows) {
    if (!r.area) res.errors.push(`Fila ${r.row}: falta el nombre del área.`);
    if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) res.errors.push(`Fila ${r.row}: el correo “${r.email}” no es válido.`);
    if (r.color && !/^#?[0-9a-fA-F]{6}$/.test(r.color)) res.warnings.push(`Fila ${r.row}: el color “${r.color}” no es válido (usa formato #2563eb); se asignará uno automático.`);
  }
  // Un área no puede tener dos áreas superiores distintas en el archivo
  const parentOf = new Map<string, { name: string; parent: string; row: number }>();
  for (const r of rows) {
    if (!r.area || !r.parent) continue;
    const prev = parentOf.get(key(r.area));
    if (prev && key(prev.parent) !== key(r.parent)) {
      res.errors.push(`Fila ${r.row}: el área “${r.area}” figura bajo “${prev.parent}” (fila ${prev.row}) y bajo “${r.parent}”. Debe tener una sola área superior.`);
    } else if (!prev) parentOf.set(key(r.area), { name: r.area, parent: r.parent, row: r.row });
    if (key(r.area) === key(r.parent)) res.errors.push(`Fila ${r.row}: el área “${r.area}” no puede depender de sí misma.`);
  }
  if (res.errors.length) return res;

  db.exec('BEGIN');
  try {
    if (mode === 'replace') db.exec('DELETE FROM people; UPDATE areas SET parent_id = NULL; DELETE FROM areas;');

    // ---------- áreas
    const areaIds = new Map<string, number>();
    // Si el ejemplo está oculto no se mezcla con lo importado; si se ve, lo real tiene prioridad
    const visible = visibleOrg(
      db.prepare('SELECT id, name, parent_id, is_demo FROM areas ORDER BY is_demo, id').all() as { id: number; name: string; parent_id: number | null; is_demo: number }[],
      db.prepare('SELECT id, name, email, area_id, is_demo FROM people ORDER BY is_demo DESC, id').all() as { id: number; name: string; email: string; area_id: number; is_demo: number }[],
    );
    for (const a of visible.areas) {
      if (!areaIds.has(key(a.name))) areaIds.set(key(a.name), a.id);
    }
    const usedColors = new Set((db.prepare('SELECT color FROM areas').all() as { color: string }[]).map((c) => c.color));
    const colorFor = new Map<string, string>();
    for (const r of rows) {
      if (r.area && r.color && /^#?[0-9a-fA-F]{6}$/.test(r.color) && !colorFor.has(key(r.area))) {
        colorFor.set(key(r.area), r.color.startsWith('#') ? r.color : `#${r.color}`);
      }
    }
    let paletteIdx = 0;
    const nextColor = () => {
      const free = PALETTE.find((c) => !usedColors.has(c));
      const c = free ?? PALETTE[paletteIdx++ % PALETTE.length];
      usedColors.add(c);
      return c;
    };

    const createdIds = new Set<number>();
    const insArea = db.prepare('INSERT INTO areas (parent_id, name, description, color, sort_order) VALUES (NULL, ?, \'\', ?, ?)');
    const ensureArea = (name: string) => {
      const k = key(name);
      if (areaIds.has(k)) return areaIds.get(k)!;
      const id = Number(insArea.run(name, colorFor.get(k) ?? nextColor(), areaIds.size).lastInsertRowid);
      areaIds.set(k, id);
      createdIds.add(id);
      res.areasCreated++;
      return id;
    };
    // Crear en el orden en que aparecen (respeta el orden del Excel en el mapa)
    for (const r of rows) {
      if (r.parent) ensureArea(r.parent);
      ensureArea(r.area);
    }
    const touchedAreas = new Set<number>();
    const setParent = db.prepare('UPDATE areas SET parent_id = ? WHERE id = ?');
    const setColor = db.prepare('UPDATE areas SET color = ? WHERE id = ?');
    for (const { name, parent } of parentOf.values()) {
      const id = areaIds.get(key(name))!;
      setParent.run(areaIds.get(key(parent))!, id);
      touchedAreas.add(id);
    }
    if (mode === 'merge' && has('color')) {
      for (const [k, c] of colorFor) {
        const id = areaIds.get(k)!;
        setColor.run(c, id);
        touchedAreas.add(id);
      }
    }
    // Fila aparte: una celda vacía no cambia lo que ya estaba
    const setAside = db.prepare('UPDATE areas SET aside = ? WHERE id = ?');
    for (const r of rows) {
      const v = key(r.aside);
      if (!v) continue;
      const id = areaIds.get(key(r.area))!;
      setAside.run(['si', 's', 'x', '1', 'true'].includes(v) ? 1 : 0, id);
      touchedAreas.add(id);
    }
    // Detectar ciclos entre áreas (A dentro de B y B dentro de A)
    const parentRows = new Map((db.prepare('SELECT id, parent_id, name FROM areas').all() as { id: number; parent_id: number | null; name: string }[]).map((a) => [a.id, a]));
    for (const a of parentRows.values()) {
      const seen = new Set<number>();
      let cur: number | null = a.id;
      while (cur != null) {
        if (seen.has(cur)) throw new ImportError(`Las áreas forman un ciclo (por ejemplo “${a.name}”). Revisa la columna “Área superior”.`);
        seen.add(cur);
        cur = parentRows.get(cur)?.parent_id ?? null;
      }
    }

    // ---------- personas
    const byEmail = new Map<string, number>();
    const byNameArea = new Map<string, number>();
    const byName = new Map<string, number[]>();
    const index = (id: number, name: string, email: string, areaId: number) => {
      if (email) byEmail.set(key(email), id);
      byNameArea.set(`${key(name)}|${areaId}`, id);
      const list = byName.get(key(name)) ?? [];
      if (!list.includes(id)) list.push(id);
      byName.set(key(name), list);
    };
    visible.people.forEach((p) => index(p.id, p.name, p.email, p.area_id));

    const insPerson = db.prepare(
      'INSERT INTO people (area_id, name, position, phone, extension, email, is_head, head_title, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    // Al actualizar, una celda vacía no borra lo que ya estaba registrado
    const updPerson = db.prepare(
      `UPDATE people SET area_id = ?, name = ?,
         position = COALESCE(NULLIF(?, ''), position), phone = COALESCE(NULLIF(?, ''), phone),
         extension = COALESCE(NULLIF(?, ''), extension), email = COALESCE(NULLIF(?, ''), email),
         is_head = COALESCE(?, is_head), head_title = COALESCE(?, head_title), sort_order = ? WHERE id = ?`,
    );
    // Personas que están en más de un área: la primera fila es su área principal y las
    // demás la agregan a otras áreas con el cargo que tiene en cada una.
    const mainArea = new Map(visible.people.map((p) => [p.id, p.area_id]));
    const emailOf = new Map(visible.people.map((p) => [p.id, key(p.email)]));
    const placed = new Set(
      (db.prepare('SELECT person_id, area_id FROM person_areas').all() as { person_id: number; area_id: number }[]).map((x) => `${x.person_id}|${x.area_id}`),
    );
    const areaNameOf = (id: number) => (db.prepare('SELECT name FROM areas WHERE id = ?').get(id) as { name: string }).name;
    const inFile = new Set(rows.filter((r) => r.name).flatMap((r) => [`${key(r.name)}|${areaIds.get(key(r.area))}`, ...(r.email ? [`${key(r.email)}|${areaIds.get(key(r.area))}`] : [])]));
    const putPlace = db.prepare(
      `INSERT INTO person_areas (person_id, area_id, position, is_head, head_title, sort_order) VALUES (?, ?, ?, COALESCE(?, 0), COALESCE(?, ''), ?)
       ON CONFLICT (person_id, area_id) DO UPDATE SET position = COALESCE(NULLIF(excluded.position, ''), position),
         is_head = COALESCE(?, is_head), head_title = COALESCE(?, head_title), sort_order = excluded.sort_order`,
    );
    const updContact = db.prepare(`UPDATE people SET phone = COALESCE(NULLIF(?, ''), phone), email = COALESCE(NULLIF(?, ''), email) WHERE id = ?`);
    const delPlace = db.prepare('DELETE FROM person_areas WHERE person_id = ? AND area_id = ?');
    const headRows: ImportRow[] = [];
    const imported: { id: number; r: ImportRow }[] = [];
    const seenInFile = new Map<number, number>();
    let order = 0;
    for (const r of rows) {
      if (!r.name) continue; // fila que solo define un área
      const areaId = areaIds.get(key(r.area))!;
      const byMail = r.email ? byEmail.get(key(r.email)) : undefined;
      const found = byMail || byNameArea.get(`${key(r.name)}|${areaId}`);
      const head = yes(r.is_head) ? 1 : 0;
      const title = headOf(r.is_head);
      headRows.push(r);

      // ¿Es alguien ya registrado que aparece en otra área?
      let other: number | undefined;
      if (found) {
        const main = mainArea.get(found)!;
        const alsoInMain = inFile.has(`${key(r.name)}|${main}`) || (r.email && inFile.has(`${key(r.email)}|${main}`));
        if (main !== areaId && (seenInFile.has(found) || placed.has(`${found}|${areaId}`) || alsoInMain)) other = found;
      } else {
        // Mismo nombre en otra área: es la misma persona, salvo que los correos digan lo contrario
        const same = (byName.get(key(r.name)) ?? []).filter((id) => !r.email || !emailOf.get(id) || emailOf.get(id) === key(r.email));
        other = same.find((id) => placed.has(`${id}|${areaId}`)) ?? (same.length === 1 ? same[0] : undefined);
        if (other == null && same.length > 1) res.warnings.push(`Fila ${r.row}: hay varias personas llamadas “${r.name}”; se creará una nueva. Usa el correo para indicar cuál es.`);
      }
      if (other != null) {
        const k = `${other}|${areaId}`;
        if (!placed.has(k)) {
          placed.add(k);
          if (!r.email) res.warnings.push(`Fila ${r.row}: “${r.name}” ya está en “${areaNameOf(mainArea.get(other)!)}”; aparecerá también en “${r.area}” como la misma persona.`);
        }
        const [h, t] = has('is_head') ? [head, title] : [null, null];
        putPlace.run(other, areaId, r.position, h, t, order++, h, t);
        updContact.run(r.phone, r.email, other);
        if (r.email) {
          byEmail.set(key(r.email), other);
          emailOf.set(other, key(r.email));
        }
        res.placements++;
        continue;
      }
      let id: number;
      if (found) {
        if (seenInFile.has(found)) {
          res.warnings.push(`Fila ${r.row}: “${r.name}” está repetido(a) (también en la fila ${seenInFile.get(found)}); se usarán los datos de la última fila.`);
        }
        updPerson.run(areaId, r.name, r.position, r.phone, r.extension, r.email, has('is_head') ? head : null, has('is_head') ? title : null, order++, found);
        id = found;
        if (!seenInFile.has(found)) res.peopleUpdated++;
      } else {
        id = Number(insPerson.run(areaId, r.name, r.position, r.phone, r.extension, r.email, head, title, order++).lastInsertRowid);
        res.peopleCreated++;
        if (!r.position) res.warnings.push(`Fila ${r.row}: “${r.name}” no tiene cargo.`);
      }
      seenInFile.set(id, r.row);
      delPlace.run(id, areaId); // su área principal no puede ser también una adicional
      placed.delete(`${id}|${areaId}`);
      mainArea.set(id, areaId);
      if (r.email || !emailOf.has(id)) emailOf.set(id, key(r.email));
      index(id, r.name, r.email, areaId);
      imported.push({ id, r });
    }

    // Cuadros sin personas: una celda vacía no cambia lo que ya estaba
    const setNoPeople = db.prepare('UPDATE areas SET no_people = ? WHERE id = ?');
    const isEmpty = db.prepare(`SELECT 1 FROM areas WHERE id = ? AND ${EMPTY_AREA}`);
    for (const r of rows) {
      const v = key(r.has_people);
      if (!v) continue;
      const id = areaIds.get(key(r.area))!;
      const none = ['no', 'n', '0', 'false', 'falso'].includes(v);
      if (none && !isEmpty.get(id)) {
        res.warnings.push(`Fila ${r.row}: “${r.area}” dice que no lleva personas, pero tiene personas registradas; se mostrarán.`);
        continue;
      }
      setNoPeople.run(none ? 1 : 0, id);
      touchedAreas.add(id);
    }

    // Jefe(s) por área
    const headsPerArea = new Map<number, string[]>();
    for (const r of headRows) {
      if (!yes(r.is_head)) continue;
      const id = areaIds.get(key(r.area))!;
      headsPerArea.set(id, [...(headsPerArea.get(id) ?? []), r.name]);
    }
    for (const [, names] of headsPerArea) {
      if (names.length > 1) res.warnings.push(`El área tiene varios jefes marcados (${names.join(', ')}); se mostrará primero ${names[0]}.`);
    }

    // ---------- "reporta a" (correo o nombre)
    const setReports = db.prepare('UPDATE people SET reports_to = ? WHERE id = ?');
    const reportsOf = new Map((db.prepare('SELECT id, reports_to FROM people').all() as { id: number; reports_to: number | null }[]).map((p) => [p.id, p.reports_to]));
    for (const { id, r } of imported) {
      if (!r.reports_to) {
        if (mode === 'merge' && has('reports_to')) {
          setReports.run(null, id);
          reportsOf.set(id, null);
        }
        continue;
      }
      const k = key(r.reports_to);
      let target = byEmail.get(k);
      if (target == null) {
        const candidates = byName.get(k) ?? [];
        if (candidates.length > 1) {
          res.warnings.push(`Fila ${r.row}: hay varias personas llamadas “${r.reports_to}”; usa su correo en “Reporta a”. Se ubicará bajo el jefe del área.`);
          continue;
        }
        target = candidates[0];
      }
      if (target == null) {
        res.warnings.push(`Fila ${r.row}: no se encontró a “${r.reports_to}” (Reporta a). Se ubicará bajo el jefe del área.`);
        continue;
      }
      // evitar ciclos
      let cur: number | null | undefined = target;
      const seen = new Set<number>();
      let cycle = false;
      while (cur != null) {
        if (cur === id || seen.has(cur)) { cycle = true; break; }
        seen.add(cur);
        cur = reportsOf.get(cur);
      }
      if (cycle) {
        res.warnings.push(`Fila ${r.row}: “${r.name}” → “${r.reports_to}” formaría un ciclo de reporte; se ignoró.`);
        continue;
      }
      setReports.run(target, id);
      reportsOf.set(id, target);
    }

    res.areasUpdated = [...touchedAreas].filter((id) => !createdIds.has(id)).length;
    if (dryRun) throw new Rollback();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    if (e instanceof ImportError) res.errors.push(e.message);
    else if (!(e instanceof Rollback)) throw e;
  }
  return res;
}

class ImportError extends Error {}
