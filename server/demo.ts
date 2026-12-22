/**
 * Datos de ejemplo: una empresa ficticia marcada con is_demo = 1, que se puede
 * cargar, ocultar, volver a mostrar o borrar sin tocar los datos reales.
 */
import { db, tx } from './db.ts';

type AreaRow = { id: number; parent_id: number | null; is_demo: number };
type PersonRow = { id: number; area_id: number; is_demo: number };

/* --------------------------------------------------------- ocultar / mostrar */

export const demoHidden = () =>
  (db.prepare("SELECT value FROM settings WHERE key = 'demo_hidden'").get() as { value: string } | undefined)?.value === '1';

export function setDemoHidden(hidden: boolean) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES ('demo_hidden', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(hidden ? '1' : '0');
}

export function demoStatus() {
  const r = db
    .prepare('SELECT (SELECT COUNT(*) FROM areas WHERE is_demo = 1) AS areas, (SELECT COUNT(*) FROM people WHERE is_demo = 1) AS people')
    .get() as { areas: number; people: number };
  return { areas: r.areas, people: r.people, hidden: demoHidden() };
}

/**
 * Si el ejemplo está oculto, deja solo los datos reales. Un área de ejemplo se
 * sigue viendo si contiene a alguien real o un área real (y también las áreas de
 * las que depende), para que nada real quede suelto o desaparezca.
 */
export function visibleOrg<A extends AreaRow, P extends PersonRow>(areas: A[], people: P[]): { areas: A[]; people: P[] } {
  if (!demoHidden()) return { areas, people };
  const realPeople = people.filter((p) => !p.is_demo);
  const byId = new Map(areas.map((a) => [a.id, a]));
  const keep = new Set<number>();
  const keepWithAncestors = (id: number | null) => {
    while (id != null && !keep.has(id)) {
      keep.add(id);
      id = byId.get(id)?.parent_id ?? null;
    }
  };
  areas.filter((a) => !a.is_demo).forEach((a) => keepWithAncestors(a.id));
  realPeople.forEach((p) => keepWithAncestors(p.area_id));
  const real = new Set(realPeople.map((p) => p.id));
  (db.prepare('SELECT person_id, area_id FROM person_areas').all() as { person_id: number; area_id: number }[])
    .filter((x) => real.has(x.person_id))
    .forEach((x) => keepWithAncestors(x.area_id));
  return { areas: areas.filter((a) => keep.has(a.id)), people: realPeople };
}

/* -------------------------------------------------------------------- borrar */

/** Borra el ejemplo. Hay que llamarla dentro de una transacción. */
export function deleteDemo() {
  const peopleDeleted = Number(db.prepare('DELETE FROM people WHERE is_demo = 1').run().changes);
  // Borra áreas de ejemplo de abajo hacia arriba mientras queden vacías
  let areasDeleted = 0;
  for (;;) {
    const removed = Number(
      db
        .prepare(
          `DELETE FROM areas WHERE is_demo = 1
             AND NOT EXISTS (SELECT 1 FROM people p WHERE p.area_id = areas.id)
             AND NOT EXISTS (SELECT 1 FROM person_areas x WHERE x.area_id = areas.id)
             AND NOT EXISTS (SELECT 1 FROM areas c WHERE c.parent_id = areas.id)`,
        )
        .run().changes,
    );
    if (!removed) break;
    areasDeleted += removed;
  }
  // Las que se conservan (tienen datos reales dentro) pasan a ser datos reales
  const areasKept = Number(db.prepare('UPDATE areas SET is_demo = 0 WHERE is_demo = 1').run().changes);
  setDemoHidden(false);
  return { areasDeleted, peopleDeleted, areasKept };
}

/* -------------------------------------------------------------------- cargar */

const firstNames = ['Lucía', 'Carlos', 'María', 'José', 'Ana', 'Luis', 'Rosa', 'Jorge', 'Carmen', 'Miguel', 'Patricia', 'Juan', 'Sofía', 'Diego', 'Valeria', 'Renzo', 'Daniela', 'Andrés', 'Gabriela', 'Fernando', 'Claudia', 'Ricardo', 'Elena', 'Martín', 'Paola', 'Óscar', 'Milagros', 'Raúl', 'Fiorella', 'César'];
const lastNames = ['Quispe', 'Flores', 'Rodríguez', 'Huamán', 'Mendoza', 'Torres', 'Castillo', 'Rojas', 'Vargas', 'Chávez', 'Ramírez', 'Gutiérrez', 'Salazar', 'Paredes', 'Cárdenas', 'Silva', 'Vega', 'Morales', 'Ríos', 'Navarro'];

function fakePerson(seq: number) {
  const f = firstNames[(seq * 7) % firstNames.length];
  const l1 = lastNames[(seq * 3) % lastNames.length];
  // nombre y primer apellido se repiten cada 60 personas: el segundo apellido cambia para no repetir a nadie
  const l2 = lastNames[(seq * 11 + 5 + Math.floor(seq / 60) * 3) % lastNames.length];
  const slug = `${f[0]}${l1}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return {
    name: `${f} ${l1} ${l2}`,
    email: `${slug}${seq + 1}@miempresa.com`,
    phone: `9${String(10000000 + (((seq + 1) * 7919) % 89999999)).padStart(8, '0')}`,
  };
}

/** roles: "Cargo" o "Cargo xN" para varias personas con el mismo cargo. */
type Spec = { name: string; head: string; roles?: string[]; color?: string; description?: string; children?: Spec[] };

const a = (name: string, head: string, ...roles: string[]): Spec => ({ name, head, roles });

const company: Spec = {
  name: 'Directorio', color: '#1d2621', description: 'Máximo órgano de gobierno de la empresa', head: 'Presidente del Directorio', roles: ['Director x3', 'Secretaria del Directorio'],
  children: [
    {
      name: 'Gerencia General', color: '#33423a', description: 'Dirección estratégica de la empresa', head: 'Gerente General', roles: ['Asistente de Gerencia x2', 'Asesor de Gerencia'],
      children: [
        {
          name: 'Administración y Finanzas', color: '#38506b', head: 'Director de Administración y Finanzas', roles: ['Asistente administrativo x2'],
          children: [
            a('Contabilidad', 'Contador General', 'Analista contable x3', 'Asistente contable x3', 'Practicante'),
            a('Tesorería', 'Jefe de Tesorería', 'Analista de tesorería x2', 'Cajero'),
            a('Créditos y Cobranzas', 'Jefe de Créditos y Cobranzas', 'Analista de créditos x2', 'Gestor de cobranzas x3'),
            a('Costos y Presupuestos', 'Jefe de Costos', 'Analista de costos x2', 'Analista de presupuestos'),
            a('Patrimonio', 'Jefe de Patrimonio', 'Asistente de activos fijos x2'),
          ],
        },
        {
          name: 'Operaciones', color: '#7b5a33', head: 'Director de Operaciones', roles: ['Asistente de operaciones', 'Planificador de producción x2'],
          children: [
            {
              name: 'Producción', color: '#8f6a3c', head: 'Gerente de Producción', roles: ['Supervisor de planta x2'],
              children: [
                a('Línea de Corte', 'Jefe de Corte', 'Operario de corte x6'),
                a('Línea de Ensamble', 'Jefe de Ensamble', 'Operario de ensamble x7'),
                a('Acabados', 'Jefe de Acabados', 'Operario de acabados x5'),
                a('Empaque', 'Jefe de Empaque', 'Operario de empaque x4'),
              ],
            },
            {
              name: 'Mantenimiento', color: '#86683a', head: 'Jefe de Mantenimiento', roles: ['Planificador de mantenimiento'],
              children: [
                a('Mantenimiento Mecánico', 'Jefe Mecánico', 'Técnico mecánico x4'),
                a('Mantenimiento Eléctrico', 'Jefe Eléctrico', 'Técnico electricista x3'),
              ],
            },
            a('Calidad', 'Jefe de Calidad', 'Analista de calidad x2', 'Inspector de calidad x3'),
            a('Seguridad y Salud', 'Jefe de SSOMA', 'Supervisor de seguridad x2', 'Médico ocupacional', 'Enfermera'),
          ],
        },
        {
          name: 'Cadena de Suministro', color: '#5b6b3a', head: 'Gerente de Cadena de Suministro', roles: ['Asistente de suministro'],
          children: [
            a('Compras', 'Jefe de Compras', 'Comprador x3', 'Asistente de compras'),
            a('Almacén Central', 'Jefe de Almacén', 'Almacenero x5', 'Montacarguista x2'),
            a('Distribución', 'Jefe de Distribución', 'Conductor x4', 'Auxiliar de reparto x3'),
            a('Comercio Exterior', 'Jefe de Comercio Exterior', 'Analista de importaciones x2'),
          ],
        },
        {
          name: 'Comercial', color: '#7a3e4d', head: 'Director Comercial', roles: ['Asistente comercial x2'],
          children: [
            {
              name: 'Ventas', color: '#8f5361', head: 'Gerente de Ventas', roles: ['Analista de ventas'],
              children: [
                a('Ventas Lima', 'Jefe de Ventas Lima', 'Ejecutivo de ventas x5'),
                a('Ventas Norte', 'Jefe de Ventas Norte', 'Ejecutivo de ventas x3'),
                a('Ventas Sur', 'Jefe de Ventas Sur', 'Ejecutivo de ventas x3'),
                a('Ventas Online', 'Jefe de Comercio Electrónico', 'Ejecutivo digital x2', 'Analista web'),
              ],
            },
            a('Marketing', 'Jefe de Marketing', 'Diseñador gráfico x2', 'Community manager', 'Analista de marketing'),
            a('Atención al Cliente', 'Jefe de Atención al Cliente', 'Asesor de servicio x6'),
          ],
        },
        {
          name: 'Recursos Humanos', color: '#2f5d46', head: 'Gerente de Recursos Humanos', roles: ['Asistente de RR. HH.'],
          children: [
            a('Selección', 'Jefe de Selección', 'Analista de selección x3'),
            a('Planillas', 'Jefe de Planillas', 'Analista de planillas x2'),
            a('Capacitación', 'Jefe de Capacitación', 'Analista de capacitación x2'),
            a('Bienestar Social', 'Jefe de Bienestar', 'Asistenta social x2'),
          ],
        },
        {
          name: 'Tecnología de la Información', color: '#5a4466', head: 'Gerente de TI', roles: ['Asistente de TI'],
          children: [
            a('Soporte Técnico', 'Jefe de Soporte', 'Técnico de soporte x4'),
            a('Desarrollo', 'Jefe de Desarrollo', 'Desarrollador x5', 'Analista funcional x2', 'Analista de pruebas'),
            a('Infraestructura', 'Jefe de Infraestructura', 'Administrador de redes', 'Administrador de servidores x2'),
            a('Ciberseguridad', 'Jefe de Ciberseguridad', 'Analista de seguridad x2'),
            a('Datos y Analítica', 'Jefe de Datos', 'Analista de datos x2', 'Ingeniero de datos'),
          ],
        },
        {
          name: 'Proyectos', color: '#8a4b3c', head: 'Gerente de Proyectos', roles: ['Coordinador de proyectos x2'],
          children: [
            a('Ingeniería', 'Jefe de Ingeniería', 'Ingeniero de diseño x3', 'Dibujante CAD x2'),
            a('Obras', 'Jefe de Obras', 'Residente de obra x2', 'Topógrafo', 'Maestro de obra x2'),
          ],
        },
        a('Legal', 'Jefe Legal', 'Abogado x3', 'Asistente legal'),
      ],
    },
    a('Auditoría Interna', 'Jefe de Auditoría', 'Auditor x3'),
  ],
};
company.children![0].children!.at(-1)!.color = '#3e7c7b'; // Legal
company.children![1].color = '#5d6670'; // Auditoría Interna

/** Tono más claro del color del área superior, para que cada familia se reconozca. */
function shade(hex: string, i: number) {
  const t = 0.1 + (i % 4) * 0.07;
  return `#${[1, 3, 5].map((p) => Math.round(parseInt(hex.slice(p, p + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('')}`;
}

const titleOf = (position: string) => /^(gerente|director|presidente)\b/i.exec(position)?.[1].toLowerCase() ?? 'jefe';

/**
 * Carga la empresa de ejemplo completa y visible. Si ya había una, la repone desde
 * cero; los datos reales no se tocan.
 */
export function loadDemo() {
  return tx(() => {
    deleteDemo();
    const insArea = db.prepare('INSERT INTO areas (parent_id, name, description, color, sort_order, is_demo) VALUES (?, ?, ?, ?, ?, 1)');
    const insPerson = db.prepare(
      'INSERT INTO people (area_id, reports_to, name, position, phone, email, is_head, head_title, sort_order, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
    );
    let seq = 0;
    const add = (spec: Spec, parentArea: number | null, parentHead: number | null, color: string, order: number) => {
      const areaId = Number(insArea.run(parentArea, spec.name, spec.description ?? '', color, order).lastInsertRowid);
      const h = fakePerson(seq++);
      const headId = Number(insPerson.run(areaId, parentHead, h.name, spec.head, h.phone, h.email, 1, titleOf(spec.head), 0).lastInsertRowid);
      let n = 0;
      for (const role of spec.roles ?? []) {
        const [, position, times] = /^(.*?)(?: x(\d+))?$/.exec(role)!;
        for (let i = 0; i < Number(times ?? 1); i++) {
          const p = fakePerson(seq++);
          insPerson.run(areaId, null, p.name, position, p.phone, p.email, 0, '', ++n);
        }
      }
      spec.children?.forEach((c, i) => add(c, areaId, headId, c.color ?? shade(color, i), i));
    };
    // Al final, para que las áreas reales queden primero en el mapa
    add(company, null, null, company.color!, 99);
    return demoStatus();
  });
}
