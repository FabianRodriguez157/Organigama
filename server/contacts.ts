import { db, tx } from './db.ts';
import { visibleOrg } from './demo.ts';

export type ContactChange = { name: string; area: string; phone?: { from: string; to: string }; email?: { from: string; to: string } };
export type ContactsResult = {
  rowsRead: number;
  updated: number;
  unchanged: number;
  changes: ContactChange[];
  notFound: string[];
  warnings: string[];
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (s: string) => EMAIL.test(s);

const str = (v: unknown, max: number) => (v == null ? '' : String(v).trim().slice(0, max));
const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Clave sin importar el orden: "PÉREZ SOTO, ANA" y "Ana Pérez Soto" son la misma persona. */
const nameKey = (s: string) => key(s).split(' ').sort().join(' ');

type P = { id: number; name: string; phone: string; email: string; area_id: number; is_demo: number };

/**
 * Completa teléfono y correo de personas que ya existen. No crea ni mueve a nadie,
 * y una celda vacía no borra lo registrado. Con `dryRun` solo calcula los cambios.
 */
export function importContacts(rawRows: unknown[], dryRun: boolean): ContactsResult {
  const { areas, people } = visibleOrg(
    db.prepare('SELECT id, name, parent_id, is_demo FROM areas').all() as { id: number; name: string; parent_id: number | null; is_demo: number }[],
    db.prepare('SELECT id, name, phone, email, area_id, is_demo FROM people').all() as P[],
  );
  const areaName = new Map(areas.map((a) => [a.id, a.name]));
  const byName = new Map<string, P[]>();
  for (const p of people) byName.set(nameKey(p.name), [...(byName.get(nameKey(p.name)) ?? []), p]);

  const res: ContactsResult = { rowsRead: 0, updated: 0, unchanged: 0, changes: [], notFound: [], warnings: [] };
  const next = new Map<number, { p: P; phone: string; email: string; row: number }>();

  rawRows.forEach((raw: any, i) => {
    const row = Number(raw?.row) || i + 2;
    const name = str(raw?.name, 120);
    const area = str(raw?.area, 120);
    const phone = str(raw?.phone, 40);
    let email = str(raw?.email, 160);
    if (!name) {
      if (phone || email) res.warnings.push(`Fila ${row}: falta el nombre; se omitió.`);
      return;
    }
    res.rowsRead++;
    let found = byName.get(nameKey(name)) ?? [];
    if (!found.length) {
      res.notFound.push(`Fila ${row}: ${name}`);
      return;
    }
    // El área solo hace falta para distinguir a personas con el mismo nombre
    if (found.length > 1) found = found.filter((p) => area && key(areaName.get(p.area_id) ?? '') === key(area));
    if (found.length !== 1) {
      res.warnings.push(`Fila ${row}: hay varias personas llamadas “${name}”; indica su área exacta. Se omitió.`);
      return;
    }
    if (email && !validEmail(email)) {
      res.warnings.push(`Fila ${row}: el correo “${email}” de ${name} no es válido; no se cambiará.`);
      email = '';
    }
    const p = found[0];
    const prev = next.get(p.id);
    if (prev) res.warnings.push(`Fila ${row}: “${name}” también está en la fila ${prev.row}; se usa la última.`);
    next.set(p.id, { p, row, phone: phone || prev?.phone || p.phone, email: email || prev?.email || p.email });
  });

  const changed = [...next.values()].filter((n) => n.phone !== n.p.phone || n.email !== n.p.email);
  res.updated = changed.length;
  res.unchanged = next.size - changed.length;
  res.changes = changed.map(({ p, phone, email }) => ({
    name: p.name,
    area: areaName.get(p.area_id) ?? '',
    ...(phone !== p.phone && { phone: { from: p.phone, to: phone } }),
    ...(email !== p.email && { email: { from: p.email, to: email } }),
  }));

  // Correos que quedarían en más de una persona (solo si el archivo los toca)
  const owners = new Map<string, string[]>();
  for (const p of people) {
    const e = (next.get(p.id)?.email ?? p.email).toLowerCase();
    if (e) owners.set(e, [...(owners.get(e) ?? []), p.name]);
  }
  for (const e of new Set(changed.filter((n) => n.email !== n.p.email).map((n) => n.email.toLowerCase()))) {
    const who = owners.get(e) ?? [];
    if (who.length > 1) res.warnings.push(`El correo ${e} quedaría en ${who.length} personas: ${who.slice(0, 4).join(', ')}${who.length > 4 ? '…' : ''}.`);
  }

  if (!dryRun && changed.length) {
    tx(() => {
      const upd = db.prepare('UPDATE people SET phone = ?, email = ? WHERE id = ?');
      for (const n of changed) upd.run(n.phone, n.email, n.p.id);
    });
  }
  return res;
}
