import readXlsxFile from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';
import { headLabel, type Area, type OrgData, type Person } from './types';
import { norm } from './utils';

export type RowKey = 'area' | 'parent' | 'name' | 'position' | 'is_head' | 'phone' | 'email' | 'reports_to' | 'color' | 'aside' | 'has_people';
export type ParsedRow = Record<RowKey, string> & { row: number };

/** Columnas de la plantilla, en orden, con los nombres alternativos que se aceptan. */
export const COLUMNS: { key: RowKey; title: string; width: number; aliases: string[] }[] = [
  { key: 'area', title: 'Área', width: 28, aliases: ['area', 'departamento', 'unidad'] },
  { key: 'parent', title: 'Área superior', width: 28, aliases: ['area superior', 'depende de', 'area padre', 'superior'] },
  { key: 'name', title: 'Nombre', width: 30, aliases: ['nombre', 'nombres', 'nombre completo', 'colaborador', 'persona', 'apellidos y nombres', 'nombres y apellidos', 'apellido y nombre', 'nombre y apellido'] },
  { key: 'position', title: 'Cargo', width: 30, aliases: ['cargo', 'puesto'] },
  { key: 'is_head', title: 'Responsable (Jefe/Gerente/Director/Presidente)', width: 22, aliases: ['responsable', 'es jefe', 'jefe', 'jefe de area', 'es responsable', 'tipo de responsable'] },
  { key: 'phone', title: 'Teléfono', width: 16, aliases: ['telefono', 'celular', 'telefono celular', 'movil', 'numero'] },
  { key: 'email', title: 'Correo', width: 32, aliases: ['correo', 'email', 'e mail', 'correo electronico', 'mail'] },
  { key: 'reports_to', title: 'Reporta a (correo o nombre)', width: 32, aliases: ['reporta a', 'jefe directo', 'reporta'] },
  { key: 'color', title: 'Color del área', width: 14, aliases: ['color', 'color del area'] },
  { key: 'aside', title: 'Fila aparte (Sí/No)', width: 16, aliases: ['fila aparte', 'subareas en fila aparte'] },
  { key: 'has_people', title: 'Lleva personas (Sí/No)', width: 20, aliases: ['lleva personas', 'tiene personas', 'con personas'] },
];

const headerKey = (s: string) =>
  norm(s).replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

const HEADER_STYLE = { fontWeight: 'bold' as const, backgroundColor: '#234838', textColor: '#ffffff' };

function build(sheets: { sheet: string; data: unknown[][]; widths?: number[] }[]) {
  return writeXlsxFile(
    sheets.map((s) => ({
      sheet: s.sheet,
      data: s.data as never,
      columns: s.widths?.map((width) => ({ width })),
      stickyRowsCount: 1,
    })),
  ).toBlob();
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const header = () => COLUMNS.map((c) => ({ value: c.title, ...HEADER_STYLE }));

/** Plantilla vacía con algunas filas de ejemplo y una hoja de instrucciones. */
export async function downloadTemplate() {
  download(await templateBlob(), 'plantilla-organigrama.xlsx');
}

export function templateBlob() {
  const ex = (...v: string[]) => v;
  const examples = [
    ex('Gerencia General', '', 'Ana Torres Ríos', 'Gerente General', 'Gerente', '987654321', 'atorres@empresa.com', '', '#1d2621'),
    ex('Gerencia General', '', 'Luis Paredes Vega', 'Asistente de Gerencia', '', '987654322', 'lparedes@empresa.com', '', ''),
    ex('Finanzas', 'Gerencia General', 'María Quispe Flores', 'Jefa de Finanzas', 'Jefe', '987654323', 'mquispe@empresa.com', 'atorres@empresa.com', '#38506b'),
    ex('Contabilidad', 'Finanzas', 'Jorge Huamán Silva', 'Contador General', 'Jefe', '', 'jhuaman@empresa.com', '', '#4f6d8a'),
    ex('Contabilidad', 'Finanzas', 'Rosa Castillo Díaz', 'Analista contable', '', '', 'rcastillo@empresa.com', '', ''),
    ex('Tesorería', 'Finanzas', '', '', '', '', '', '', '#6a86a1'),
  ];
  const instructions = [
    ['Cómo llenar la plantilla'],
    [''],
    ['• Cada fila es una persona. Escribe en “Área” el área donde trabaja.'],
    ['• “Área superior” indica de qué área depende. Déjalo vacío para el área más alta (ej. Gerencia General).'],
    ['• Basta con poner el “Área superior” en una de las filas de esa área.'],
    ['• Para crear un área sin personas, llena solo “Área” (y opcionalmente “Área superior” y “Color”).'],
    ['• Si alguien está en varias áreas, pon una fila por cada área con su cargo en ella. La primera fila es su área principal.'],
    ['• “Responsable”: para quien está a cargo del área escribe Jefe, Gerente, Director o Presidente (también vale «Sí», que cuenta como Jefe). Déjalo vacío para el resto.'],
    ['• “Reporta a”: correo (recomendado) o nombre de su jefe directo. Si lo dejas vacío, queda bajo el jefe de su área.'],
    ['• “Color del área”: código como #2f5d46. Si lo dejas vacío se asigna uno automáticamente.'],
    ['• “Fila aparte”: escribe Sí en un área agrupadora (ej. Empresas del Grupo) para que sus subáreas salgan en una fila propia debajo del área superior.'],
    ['• “Lleva personas”: escribe No en un área que solo es parte de la estructura, para que en el organigrama no salga «0 personas».'],
    ['• Los nombres de las áreas deben ser únicos (no dos áreas llamadas igual).'],
    ['• Si importas en modo “Agregar / actualizar”, las personas se reconocen por su correo (o por nombre + área).'],
  ].map((r, i) => (i === 0 ? [{ value: r[0], fontWeight: 'bold' as const, fontSize: 14 }] : r));
  return build([
    { sheet: 'Organigrama', data: [header(), ...examples], widths: COLUMNS.map((c) => c.width) },
    { sheet: 'Instrucciones', data: instructions, widths: [110] },
  ]);
}

/** Exporta el organigrama actual en el mismo formato de la plantilla. */
export async function exportOrg(data: OrgData) {
  download(await exportBlob(data), `organigrama-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportBlob(data: OrgData) {
  const areaById = new Map(data.areas.map((a) => [a.id, a]));
  const personById = new Map(data.people.map((p) => [p.id, p]));
  const children = new Map<number | null, Area[]>();
  for (const a of data.areas) {
    const p = a.parent_id != null && areaById.has(a.parent_id) ? a.parent_id : null;
    children.set(p, [...(children.get(p) ?? []), a]);
  }
  const ordered: Area[] = [];
  const walk = (p: number | null) => {
    for (const a of (children.get(p) ?? []).sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name))) {
      ordered.push(a);
      walk(a.id);
    }
  };
  walk(null);

  const rows: string[][] = [];
  for (const a of ordered) {
    const parent = a.parent_id != null ? (areaById.get(a.parent_id)?.name ?? '') : '';
    const people = data.people.filter((p) => p.area_id === a.id);
    if (!people.length) rows.push([a.name, parent, '', '', '', '', '', '', a.color, a.aside ? 'Sí' : '', a.no_people ? 'No' : 'Sí']);
    people.forEach((p, i) => {
      const boss = p.reports_to != null ? personById.get(p.reports_to) : undefined;
      rows.push([
        a.name, parent, p.name, p.position, headLabel(p), p.phone, p.email,
        boss ? boss.email || boss.name : '', i === 0 ? a.color : '', i === 0 && a.aside ? 'Sí' : '', '',
      ]);
    });
  }
  // Al final, quienes además están en otras áreas (la primera fila de cada persona es su área principal)
  for (const x of data.placements ?? []) {
    const p = personById.get(x.person_id);
    const a = areaById.get(x.area_id);
    if (p && a) rows.push([a.name, '', p.name, x.position, headLabel(x), '', p.email, '', '', '', '']);
  }
  return build([{ sheet: 'Organigrama', data: [header(), ...rows], widths: COLUMNS.map((c) => c.width) }]);
}

const cellText = (v: unknown) => {
  if (v == null) return '';
  if (v instanceof Date) return v.toLocaleDateString('es');
  if (typeof v === 'boolean') return v ? 'Sí' : '';
  if (typeof v === 'number') return String(v);
  return String(v).trim();
};

/** Busca la fila de encabezados y lee las filas de debajo. `ok` decide si los encabezados sirven. */
async function readRows(file: Blob, ok: (keys: Set<RowKey>) => boolean) {
  let sheets;
  try {
    sheets = await readXlsxFile(file);
  } catch {
    throw new Error('No se pudo leer el archivo. Asegúrate de que sea un Excel (.xlsx).');
  }
  for (const s of sheets) {
    const data = s.data;
    for (let h = 0; h < Math.min(15, data.length); h++) {
      const map = new Map<RowKey, number>();
      data[h].forEach((cell, col) => {
        const k = headerKey(cellText(cell));
        if (!k) return;
        const c = COLUMNS.find((c) => c.aliases.includes(k));
        if (c && !map.has(c.key)) map.set(c.key, col);
      });
      if (!ok(new Set(map.keys()))) continue;
      const rows: ParsedRow[] = [];
      for (let i = h + 1; i < data.length; i++) {
        const r = { row: i + 1 } as ParsedRow;
        for (const c of COLUMNS) r[c.key] = map.has(c.key) ? cellText(data[i][map.get(c.key)!]) : '';
        if (COLUMNS.some((c) => r[c.key])) rows.push(r);
      }
      return { rows, sheet: s.sheet, columns: [...map.keys()] };
    }
  }
  return null;
}

/** Lee un .xlsx y devuelve las filas reconocidas. Lanza un error con un mensaje claro si no puede. */
export async function parseExcel(file: Blob): Promise<{ rows: ParsedRow[]; sheet: string; missing: string[]; columns: RowKey[] }> {
  const r = await readRows(file, (k) => k.has('area') && k.size >= 2);
  if (!r) throw new Error('No se encontró una fila de encabezados con al menos la columna “Área”. Usa la plantilla como guía.');
  return { ...r, missing: COLUMNS.filter((c) => !r.columns.includes(c.key) && c.key !== 'aside' && c.key !== 'has_people').map((c) => c.title) };
}

/* ------------------------------------------------ contactos (teléfono y correo) */

export type ContactRow = Pick<ParsedRow, 'row' | 'name' | 'area' | 'phone' | 'email'>;

/** Plantilla de contactos: una fila por persona ya registrada, lista para llenar teléfono y correo. */
export async function downloadContactsTemplate(people: (Person & { area: string })[]) {
  download(await contactsBlob(people), 'plantilla-contactos.xlsx');
}

export function contactsBlob(people: (Person & { area: string })[]) {
  // Formato de texto: conserva ceros a la izquierda y permite escribir +51…
  const asText = (v: string) => ({ value: v || undefined, type: String, format: '@' });
  const head = ['Nombre', 'Área', 'Cargo', 'Teléfono', 'Correo'].map((value) => ({ value, ...HEADER_STYLE }));
  return build([
    {
      sheet: 'Contactos',
      data: [head, ...people.map((p) => [p.name, p.area, p.position, asText(p.phone), asText(p.email)])],
      widths: [40, 36, 48, 20, 38],
    },
    {
      sheet: 'Instrucciones',
      data: [
        [{ value: 'Cómo llenar los contactos', fontWeight: 'bold' as const, fontSize: 14 }],
        [''],
        ['• Llena solo las columnas “Teléfono” y “Correo”. No cambies los nombres.'],
        ['• Una celda vacía no borra lo que ya estaba registrado.'],
        ['• “Área” solo se usa para distinguir a personas con el mismo nombre; “Cargo” es informativo.'],
        ['• Al subirlo no se crean personas nuevas ni se mueven de área.'],
      ],
      widths: [100],
    },
  ]);
}

/** Lee un Excel de contactos: necesita Nombre y al menos Teléfono o Correo. */
export async function parseContacts(file: Blob): Promise<ContactRow[]> {
  const r = await readRows(file, (k) => k.has('name') && (k.has('phone') || k.has('email')));
  if (!r) throw new Error('El Excel debe tener la columna “Nombre” y al menos “Teléfono” o “Correo”. Usa la plantilla como guía.');
  return r.rows.map(({ row, name, area, phone, email }) => ({ row, name, area, phone, email })).filter((x) => x.name || x.phone || x.email);
}
