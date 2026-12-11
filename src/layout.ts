import type { Area } from './types';

/** Tamaños del mapa (en píxeles del "mundo", antes del zoom). */
export const NW = 268; // ancho de una tarjeta de área
export const NH = 128; // alto de una tarjeta de área
const GX = 44; // separación horizontal entre hermanos
const GY = 88; // separación vertical entre niveles
const STACK_TOP = 46; // distancia entre el padre y una columna apilada
const SGY = 22; // separación vertical dentro de una columna apilada
const SGX = 60; // separación entre las dos columnas apiladas

export type LNode = {
  area: Area;
  children: LNode[];
  depth: number;
  x: number;
  y: number;
  w: number; // ancho del subárbol
  h: number; // alto del subárbol
  stacked: boolean;
  cols: number;
};

export type Layout = {
  nodes: LNode[];
  edges: string[];
  width: number;
  height: number;
  byId: Map<number, LNode>;
};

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
    return { area: a, depth, children: kids.map((c) => build(c, depth + 1)), x: 0, y: 0, w: 0, h: 0, stacked: false, cols: 1 };
  };
  const roots = (byParent.get(null) ?? []).map((a) => build(a, 0));

  const measure = (n: LNode) => {
    n.children.forEach(measure);
    const k = n.children;
    if (!k.length) {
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

  const edges: string[] = [];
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
          edges.push(`M${trunk},${c.y + NH / 2} H${c.x}`);
        });
        const last = n.children[n.children.length - 1];
        edges.push(`M${trunk},${top + NH} V${last.y + NH / 2}`);
      } else {
        const cx = left + n.w / 2;
        n.x = cx - NW / 2;
        n.children.forEach((c, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          c.x = col === 0 ? cx - SGX / 2 - NW : cx + SGX / 2;
          c.y = top + NH + STACK_TOP + row * (NH + SGY);
          edges.push(`M${cx},${c.y + NH / 2} H${col === 0 ? c.x + NW : c.x}`);
        });
        const lastY = top + NH + STACK_TOP + (rows - 1) * (NH + SGY) + NH / 2;
        edges.push(`M${cx},${top + NH} V${lastY}`);
      }
      return;
    }
    n.x = left + (n.w - NW) / 2;
    if (!n.children.length) return;
    const cw = n.children.reduce((s, c) => s + c.w, 0) + GX * (n.children.length - 1);
    let cl = left + (n.w - cw) / 2;
    for (const c of n.children) {
      place(c, cl, top + NH + GY);
      cl += c.w + GX;
    }
    for (const c of n.children) {
      edges.push(elbow(n.x + NW / 2, top + NH, c.x + NW / 2, c.y, top + NH + GY / 2));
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
    n.children.forEach(collect);
  };
  roots.forEach(collect);

  return {
    nodes,
    edges,
    width: Math.max(0, left - GX * 2),
    height,
    byId: new Map(nodes.map((n) => [n.area.id, n])),
  };
}
