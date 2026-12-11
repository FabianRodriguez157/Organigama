/**
 * Carga datos de ejemplo para ver el organigrama funcionando.
 * Uso: npm run seed:demo           (solo si la base está vacía)
 *      npm run seed:demo -- --force (borra áreas y personas y vuelve a cargar)
 */
import { db, tx } from './db.ts';

const force = process.argv.includes('--force');
const { n } = db.prepare('SELECT COUNT(*) AS n FROM areas').get() as { n: number };
if (n > 0 && !force) {
  console.log('Ya existen áreas. Usa "npm run seed:demo -- --force" para reemplazarlas por los datos de ejemplo.');
  process.exit(0);
}

const firstNames = ['Lucía', 'Carlos', 'María', 'José', 'Ana', 'Luis', 'Rosa', 'Jorge', 'Carmen', 'Miguel', 'Patricia', 'Juan', 'Sofía', 'Diego', 'Valeria', 'Renzo', 'Daniela', 'Andrés', 'Gabriela', 'Fernando', 'Claudia', 'Ricardo', 'Elena', 'Martín', 'Paola', 'Óscar', 'Milagros', 'Raúl', 'Fiorella', 'César'];
const lastNames = ['Quispe', 'Flores', 'Rodríguez', 'Huamán', 'Mendoza', 'Torres', 'Castillo', 'Rojas', 'Vargas', 'Chávez', 'Ramírez', 'Gutiérrez', 'Salazar', 'Paredes', 'Cárdenas', 'Silva', 'Vega', 'Morales', 'Ríos', 'Navarro'];

let seq = 0;
function fakePerson() {
  const f = firstNames[(seq * 7) % firstNames.length];
  const l1 = lastNames[(seq * 3) % lastNames.length];
  const l2 = lastNames[(seq * 11 + 5) % lastNames.length];
  seq++;
  const slug = `${f[0]}${l1}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return {
    name: `${f} ${l1} ${l2}`,
    email: `${slug}${seq}@miempresa.com`,
    phone: `9${String(10000000 + ((seq * 7919) % 89999999)).padStart(8, '0')}`,
    extension: '',
  };
}

type Spec = { name: string; color: string; description?: string; head: string; roles: string[]; children?: Spec[] };

const org: Spec = {
  name: 'Gerencia General', color: '#1d2621', description: 'Dirección estratégica de la empresa', head: 'Gerente General', roles: ['Asistente de Gerencia'],
  children: [
    {
      name: 'Administración y Finanzas', color: '#4f6d8a', head: 'Gerente de Administración y Finanzas', roles: ['Asistente administrativo'],
      children: [
        { name: 'Contabilidad', color: '#6a86a1', head: 'Contador General', roles: ['Analista contable', 'Analista contable', 'Asistente contable', 'Asistente contable', 'Practicante'] },
        { name: 'Tesorería', color: '#8aa0b5', head: 'Jefe de Tesorería', roles: ['Analista de tesorería', 'Asistente de cobranzas'] },
        { name: 'Logística', color: '#38506b', head: 'Jefe de Logística', roles: ['Comprador', 'Comprador', 'Almacenero', 'Almacenero', 'Asistente de logística'] },
      ],
    },
    {
      name: 'Operaciones', color: '#9a6a3a', head: 'Gerente de Operaciones', roles: [],
      children: [
        { name: 'Producción', color: '#a07d45', head: 'Jefe de Producción', roles: ['Supervisor de planta', 'Supervisor de planta', 'Operario', 'Operario', 'Operario', 'Operario', 'Operario', 'Operario'] },
        { name: 'Mantenimiento', color: '#7b5a33', head: 'Jefe de Mantenimiento', roles: ['Técnico mecánico', 'Técnico electricista', 'Técnico electricista'] },
        { name: 'Calidad', color: '#b4935e', head: 'Jefe de Calidad', roles: ['Analista de calidad', 'Inspector de calidad'] },
        { name: 'Seguridad y Salud', color: '#86683a', head: 'Jefe de SSOMA', roles: ['Supervisor de seguridad'] },
      ],
    },
    {
      name: 'Comercial', color: '#8f5361', head: 'Gerente Comercial', roles: [],
      children: [
        { name: 'Ventas', color: '#a56b78', head: 'Jefe de Ventas', roles: ['Ejecutivo de ventas', 'Ejecutivo de ventas', 'Ejecutivo de ventas', 'Ejecutivo de ventas', 'Asistente comercial'] },
        { name: 'Marketing', color: '#7a3e4d', head: 'Jefe de Marketing', roles: ['Diseñador gráfico', 'Community manager'] },
        { name: 'Atención al Cliente', color: '#b9878f', head: 'Coordinador de Atención', roles: ['Asesor de servicio', 'Asesor de servicio', 'Asesor de servicio'] },
      ],
    },
    {
      name: 'Recursos Humanos', color: '#2f5d46', head: 'Jefe de Recursos Humanos', roles: ['Analista de selección', 'Analista de planillas', 'Asistenta social'],
    },
    {
      name: 'Tecnología de la Información', color: '#6b4e71', head: 'Jefe de TI', roles: [],
      children: [
        { name: 'Soporte Técnico', color: '#80667f', head: 'Coordinador de Soporte', roles: ['Técnico de soporte', 'Técnico de soporte'] },
        { name: 'Desarrollo', color: '#5a4466', head: 'Líder de Desarrollo', roles: ['Desarrollador', 'Desarrollador', 'Analista funcional'] },
        { name: 'Infraestructura', color: '#97808f', head: 'Administrador de Redes', roles: ['Analista de infraestructura'] },
      ],
    },
    { name: 'Legal', color: '#3e7c7b', head: 'Jefe Legal', roles: ['Abogado', 'Asistente legal'] },
  ],
};

const insArea = db.prepare('INSERT INTO areas (parent_id, name, description, color, sort_order, is_demo) VALUES (?, ?, ?, ?, ?, 1)');
const insPerson = db.prepare(
  'INSERT INTO people (area_id, reports_to, name, position, phone, extension, email, is_head, head_title, sort_order, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
);

function add(spec: Spec, parentArea: number | null, parentHead: number | null, order: number) {
  const areaId = Number(insArea.run(parentArea, spec.name, spec.description ?? '', spec.color, order).lastInsertRowid);
  const h = fakePerson();
  const title = /^gerente/i.test(spec.head) ? 'gerente' : /^director/i.test(spec.head) ? 'director' : /^president/i.test(spec.head) ? 'presidente' : 'jefe';
  const headId = Number(insPerson.run(areaId, parentHead, h.name, spec.head, h.phone, h.extension, h.email, 1, title, 0).lastInsertRowid);
  spec.roles.forEach((role, i) => {
    const p = fakePerson();
    insPerson.run(areaId, null, p.name, role, p.phone, p.extension, p.email, 0, '', i + 1);
  });
  spec.children?.forEach((c, i) => add(c, areaId, headId, i));
}

tx(() => {
  db.exec('DELETE FROM people; UPDATE areas SET parent_id = NULL; DELETE FROM areas;');
  add(org, null, null, 0);
});
const totals = db.prepare('SELECT (SELECT COUNT(*) FROM areas) AS a, (SELECT COUNT(*) FROM people) AS p').get() as { a: number; p: number };
console.log(`Datos de ejemplo cargados: ${totals.a} áreas y ${totals.p} personas.`);
