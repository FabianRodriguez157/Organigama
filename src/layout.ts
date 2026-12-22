import type { Area } from './types';

/** Tamaños del mapa (en píxeles del "mundo", antes del zoom). */
export const NW = 268; // ancho de una tarjeta de área
export const NH = 128; // alto de una tarjeta de área
const GX = 44; // separación horizontal entre hermanos
const GY = 88; // separación vertical entre niveles
const STACK_TOP = 46; // distancia entre el padre y una columna apilada
const SGY = 22; // separación vertical dentro de una columna apilada
const SGX = 60; // separación entre las dos columnas apiladas
const ROW_BUS = 84; // filas aparte: distancia del padre a la línea (deja sitio al título)
const ROW_GAP = 104; // filas aparte: hueco central por donde baja la línea principal
export const LABEL_H = 58; // alto del título de una fila aparte

export type LNode = {
  area: Area;
  children: LNode[];
  rows: LNode[]; // grupos cuyas subáreas van en una fila aparte
  depth: number;
  x: number;
  y: number;
  w: number; // ancho del subárbol
  h: number; // alto del subárbol
  stacked: boolean;
  cols: number;
};

export type Box = { x: number; y: number; w: number; h: number };

/** Bloque que representa un área grande en la vista de lejos. */
export type Region = Box & {
  area: Area;
  /** trunk = por encima de donde se abre el organigrama (ej. Directorio); row = fila aparte; main = área grande */
  kind: 'trunk' | 'row' | 'main';
  /** Dónde está de verdad en el mapa, para acercarse a ella */
  target: Box;
  /** Sus tarjetas, para el mini esquema de fondo */
  mini: { x: number; y: number }[];
  lines: string[];
  size: number; // tamaño del título, en píxeles del mapa
};

export type Layout = {
  regions: Region[];
  /** Líneas que unen los bloques en la vista de lejos */
  regionEdges: string[];
  nodes: LNode[];
  /** Títulos de las filas aparte */
  labels: LNode[];
  edges: { d: string; color?: string }[];
  width: number;
  height: number;
  byId: Map<number, LNode>;
};

const PAD = 12; // margen alrededor de las tarjetas de un área grande
const TILE_GAP = 60; // separación entre bloques en la vista de lejos
const TILE_VGAP = 110;
const BAND_H = 290; // alto de los bloques de arriba (Directorio, filas aparte)

/** Reparte el título en las líneas que permiten la letra más grande dentro de w × h. */
function fitTitle(name: string, w: number, h: number) {
  const words = name.replace(/^área\s+(de\s+)?/i, '').split(/\s+/).filter(Boolean);
  if (!words.length) words.push(name);
  words[0] = words[0][0].toUpperCase() + words[0].slice(1);
  let best = { lines: [words.join(' ')], size: 0 };
  for (let max = 1; max <= Math.min(4, words.length); max++) {
    // ancho mínimo de línea con el que el texto cabe en `max` líneas
    for (let width = Math.max(...words.map((x) => x.length)); ; width++) {
      const lines: string[] = [];
      for (const x of words) {
        const last = lines[lines.length - 1];
        if (last && last.length + 1 + x.length <= width) lines[lines.length - 1] = `${last} ${x}`;
        else lines.push(x);
      }
      if (lines.length > max) continue;
      const longest = Math.max(...lines.map((l) => l.length));
      const size = Math.min(210, (w * 0.92) / (longest * 0.58), (h * 0.84) / (lines.length * 1.1));
      if (size > best.size) best = { lines, size };
      break;
    }
  }
  // Un guion que queda al final de una línea sobra
  best.lines = best.lines.map((l, i) => (i < best.lines.length - 1 ? l.replace(/\s[-–·]$/, '') : l));
  return best;
}

/**
 * Vista de lejos: se baja desde la raíz mientras haya una sola rama y, donde el
 * organigrama se abre, cada rama es un bloque. Los bloques tienen todos el mismo
 * tamaño, sin importar cuántas subáreas tenga cada uno.
 */
function buildRegions(roots: LNode[], width: number): Pick<Layout, 'regions' | 'regionEdges'> {
  const top: { n: LNode; kind: 'trunk' | 'row' }[] = [];
  let main = roots;
  while (main.length === 1 && main[0].children.length + main[0].rows.length > 0) {
    top.push({ n: main[0], kind: 'trunk' }, ...main[0].rows.map((n) => ({ n, kind: 'row' as const })));
    main = main[0].children;
  }
  if (main.length + top.filter((t) => t.kind === 'row').length < 2) return { regions: [], regionEdges: [] };

  const make = (n: LNode, kind: Region['kind'], box: Box): Region => {
    const mini: LNode[] = [];
    const add = (c: LNode, self = true) => {
      if (self) mini.push(c);
      c.rows.forEach((r) => add(r, false));
      c.children.forEach((k) => add(k));
    };
    if (kind === 'trunk') mini.push(n);
    else add(n, kind === 'main');
    const x = Math.min(...mini.map((c) => c.x)) - PAD;
    const y = Math.min(...mini.map((c) => c.y)) - PAD;
    const target = { x, y, w: Math.max(...mini.map((c) => c.x)) + NW + PAD - x, h: Math.max(...mini.map((c) => c.y)) + NH + PAD - y };
    return { area: n.area, kind, ...box, target, mini: kind === 'trunk' ? [] : mini.map((c) => ({ x: c.x, y: c.y })), ...fitTitle(n.area.name, box.w, box.h) };
  };

  const count = Math.max(main.length, 1);
  const w = Math.min((width - TILE_GAP * (count - 1)) / count, 2400);
  const h = Math.min(Math.max(w * 0.62, 420), 1100);
  const total = w * count + TILE_GAP * (count - 1);
  const mid = width / 2;
  const regions: Region[] = [];
  let y = 0;
  for (const t of top) {
    const bw = Math.min(width, w * 2 + TILE_GAP);
    regions.push(make(t.n, t.kind, { x: mid - bw / 2, y, w: bw, h: BAND_H }));
    y += BAND_H + TILE_VGAP;
  }
  main.forEach((n, i) => regions.push(make(n, 'main', { x: mid - total / 2 + i * (w + TILE_GAP), y, w, h })));

  // Misma letra para los bloques de arriba, y otra para las áreas grandes
  for (const isMain of [false, true]) {
    const same = regions.filter((r) => (r.kind === 'main') === isMain);
    const size = Math.max(80, Math.min(...same.map((r) => r.size)));
    same.forEach((r) => (r.size = size));
  }
  const regionEdges = regions
    .filter((r) => top.length > 0 && r.kind === 'main')
    .map((r) => elbow(mid, BAND_H, r.x + r.w / 2, r.y, r.y - TILE_VGAP / 2));
  if (!main.length) regionEdges.push(`M${mid},${BAND_H} V${y - BAND_H - TILE_VGAP}`);
  return { regions, regionEdges };
}

/** Codo con esquinas redondeadas entre (x1,y1) y (x2,y2) pasando por midY. */
function elbow(x1: number, y1: number, x2: number, y2: number, midY: number) {
  if (Math.abs(x2 - x1) < 1) return `M${x1},${y1} V${y2}`;
  const dir = x2 > x1 ? 1 : -1;
  const r = Math.min(14, Math.abs(x2 - x1) / 2, (midY - y1) / 1.5, (y2 - midY) / 1.5);
  return `M${x1},${y1} V${midY - r} Q${x1},${midY} ${x1 + dir * r},${midY} H${x2 - dir * r} Q${x2},${midY} ${x2},${midY + r} V${y2}`;
}

/**
 * Calcula la posición de cada área. Si un área tiene 4 o más subáreas que no
 * tienen hijos, se apilan en columna(s) para que el mapa no sea tan ancho.
 * Las áreas marcadas como "fila aparte" no llevan tarjeta: sus subáreas forman
 * una fila entre el área superior y el resto de sus subáreas.
 */
export function layoutAreas(areas: Area[]): Layout {
  const ids = new Set(areas.map((a) => a.id));
  const byParent = new Map<number | null, Area[]>();
  for (const a of areas) {
    const p = a.parent_id != null && ids.has(a.parent_id) ? a.parent_id : null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(a);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const seen = new Set<number>();
  const build = (a: Area, depth: number): LNode => {
    seen.add(a.id);
    const kids = (byParent.get(a.id) ?? []).filter((c) => !seen.has(c.id));
    const nodes = kids.map((c) => build(c, depth + 1));
    const isRow = (c: LNode) => !!c.area.aside && c.children.length + c.rows.length > 0;
    // Un grupo dentro de otro grupo se trata como área normal
    const inRow = !!a.aside && a.parent_id != null && ids.has(a.parent_id);
    const rows = inRow ? [] : nodes.filter(isRow);
    return { area: a, depth, children: nodes.filter((c) => !rows.includes(c)), rows, x: 0, y: 0, w: 0, h: 0, stacked: false, cols: 1 };
  };
  const roots = (byParent.get(null) ?? []).map((a) => build(a, 0));

  const span = (list: LNode[]) => list.reduce((s, c) => s + c.w, 0) + GX * Math.max(0, list.length - 1);
  /** Reparte una fila a ambos lados de la línea principal (si esta sigue hacia abajo). */
  const halves = (n: LNode, r: LNode) => {
    const through = n.children.length > 0 || n.rows[n.rows.length - 1] !== r;
    const cut = through ? Math.ceil(r.children.length / 2) : r.children.length;
    return { through, left: r.children.slice(0, cut), right: r.children.slice(cut) };
  };

  const measure = (n: LNode) => {
    n.children.forEach(measure);
    const k = n.children;
    if (n.rows.length) {
      let w = Math.max(NW, span(k));
      let h = NH;
      for (const r of n.rows) {
        r.children.forEach(measure);
        const { through, left, right } = halves(n, r);
        w = Math.max(w, through ? 2 * Math.max(span(left), span(right)) + ROW_GAP : span(left));
        r.h = Math.max(...r.children.map((c) => c.h));
        h += ROW_BUS + GY / 2 + r.h;
      }
      n.w = w;
      n.h = h + (k.length ? GY + Math.max(...k.map((c) => c.h)) : 0);
    } else if (!k.length) {
      n.w = NW;
      n.h = NH;
    } else if (k.length >= 4 && k.every((c) => !c.children.length)) {
      n.stacked = true;
      n.cols = k.length >= 8 ? 2 : 1;
      const rows = Math.ceil(k.length / n.cols);
      n.w = n.cols === 1 ? NW + 48 : NW * 2 + SGX;
      n.h = NH + STACK_TOP + rows * NH + (rows - 1) * SGY;
    } else {
      const cw = k.reduce((s, c) => s + c.w, 0) + GX * (k.length - 1);
      n.w = Math.max(NW, cw);
      n.h = NH + GY + Math.max(...k.map((c) => c.h));
    }
  };

  const edges: Layout['edges'] = [];
  const labels: LNode[] = [];
  const place = (n: LNode, left: number, top: number) => {
    n.y = top;
    if (n.stacked) {
      const rows = Math.ceil(n.children.length / n.cols);
      if (n.cols === 1) {
        n.x = left;
        const trunk = left + 24;
        n.children.forEach((c, i) => {
          c.x = left + 48;
          c.y = top + NH + STACK_TOP + i * (NH + SGY);
          edges.push({ d: `M${trunk},${c.y + NH / 2} H${c.x}` });
        });
        const last = n.children[n.children.length - 1];
        edges.push({ d: `M${trunk},${top + NH} V${last.y + NH / 2}` });
      } else {
        const cx = left + n.w / 2;
        n.x = cx - NW / 2;
        n.children.forEach((c, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          c.x = col === 0 ? cx - SGX / 2 - NW : cx + SGX / 2;
          c.y = top + NH + STACK_TOP + row * (NH + SGY);
          edges.push({ d: `M${cx},${c.y + NH / 2} H${col === 0 ? c.x + NW : c.x}` });
        });
        const lastY = top + NH + STACK_TOP + (rows - 1) * (NH + SGY) + NH / 2;
        edges.push({ d: `M${cx},${top + NH} V${lastY}` });
      }
      return;
    }
    n.x = left + (n.w - NW) / 2;
    const mid = n.x + NW / 2;
    let base = top + NH; // borde inferior de lo ya colocado
    for (const r of n.rows) {
      const busY = base + ROW_BUS;
      const rowTop = busY + GY / 2;
      const h = halves(n, r);
      const put = (list: LNode[], from: number) => {
        for (const c of list) {
          place(c, from, rowTop);
          edges.push({ d: elbow(mid, base, c.x + NW / 2, c.y, busY), color: r.area.color });
          from += c.w + GX;
        }
      };
      put(h.left, h.through ? mid - ROW_GAP / 2 - span(h.left) : mid - span(h.left) / 2);
      put(h.right, mid + ROW_GAP / 2);
      r.x = r.children[0].x + NW / 2;
      r.y = busY - LABEL_H - 8;
      labels.push(r);
      base = rowTop + r.h;
    }
    if (!n.children.length) return;
    const cw = span(n.children);
    let cl = left + (n.w - cw) / 2;
    for (const c of n.children) {
      place(c, cl, base + GY);
      cl += c.w + GX;
    }
    for (const c of n.children) {
      edges.push({ d: elbow(mid, top + NH, c.x + NW / 2, c.y, base + GY / 2) });
    }
  };

  let left = 0;
  let height = 0;
  for (const r of roots) {
    measure(r);
    place(r, left, 0);
    left += r.w + GX * 2;
    height = Math.max(height, r.h);
  }

  const nodes: LNode[] = [];
  const collect = (n: LNode) => {
    nodes.push(n);
    n.rows.forEach((r) => r.children.forEach(collect));
    n.children.forEach(collect);
  };
  roots.forEach(collect);

  return {
    ...buildRegions(roots, Math.max(0, left - GX * 2)),
    nodes,
    labels,
    edges,
    width: Math.max(0, left - GX * 2),
    height,
    byId: new Map([...nodes, ...labels].map((n) => [n.area.id, n])),
  };
}
