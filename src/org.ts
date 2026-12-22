import type { Area, OrgData, Person } from './types';

/** Índices para consultar rápido el organigrama. */
export function indexOrg(data: OrgData) {
  const areaById = new Map(data.areas.map((a) => [a.id, a]));
  const personById = new Map(data.people.map((p) => [p.id, p]));
  // Cada persona en su área principal y, además, en las otras áreas donde tiene un cargo
  const appearances: Person[] = [
    ...data.people,
    ...(data.placements ?? []).flatMap((x) => {
      const p = personById.get(x.person_id);
      return p && areaById.has(x.area_id)
        ? [{ ...p, area_id: x.area_id, position: x.position || p.position, is_head: x.is_head, head_title: x.head_title, sort_order: x.sort_order, reports_to: null, extra: 1 }]
        : [];
    }),
  ];
  const appearancesOf = (id: number) => appearances.filter((p) => p.id === id);
  const peopleByArea = new Map<number, Person[]>();
  const childAreas = new Map<number, Area[]>();
  for (const p of appearances) {
    if (!peopleByArea.has(p.area_id)) peopleByArea.set(p.area_id, []);
    peopleByArea.get(p.area_id)!.push(p);
  }
  for (const a of data.areas) {
    if (a.parent_id == null) continue;
    if (!childAreas.has(a.parent_id)) childAreas.set(a.parent_id, []);
    childAreas.get(a.parent_id)!.push(a);
  }

  /** Personas distintas en el área y sus subáreas (quien está en varias se cuenta una vez). */
  const members = new Map<number, Set<number>>();
  const membersOf = (id: number, guard = new Set<number>()): Set<number> => {
    if (members.has(id)) return members.get(id)!;
    if (guard.has(id)) return new Set();
    guard.add(id);
    const set = new Set((peopleByArea.get(id) ?? []).map((p) => p.id));
    for (const c of childAreas.get(id) ?? []) for (const m of membersOf(c.id, guard)) set.add(m);
    members.set(id, set);
    return set;
  };
  const total = (id: number) => membersOf(id).size;

  const ancestors = (id: number) => {
    const out: Area[] = [];
    const seen = new Set<number>();
    let cur = areaById.get(id)?.parent_id ?? null;
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      const a = areaById.get(cur);
      if (!a) break;
      out.unshift(a);
      cur = a.parent_id;
    }
    return out;
  };

  const headOf = (areaId: number) => peopleByArea.get(areaId)?.find((p) => p.is_head);

  /** Jefe directo: el indicado en "reporta a" o, si no hay, el jefe de su área. */
  const managerOf = (p: Person): Person | undefined => {
    // (si esa persona es del ejemplo y está oculta, se usa el responsable del área)
    const boss = p.reports_to != null ? personById.get(p.reports_to) : undefined;
    if (boss) return boss;
    // Un jefe sin "reporta a" depende del jefe del área superior
    let areaId: number | null = p.is_head ? (areaById.get(p.area_id)?.parent_id ?? null) : p.area_id;
    const seen = new Set<number>();
    while (areaId != null && !seen.has(areaId)) {
      seen.add(areaId);
      const head = headOf(areaId);
      if (head && head.id !== p.id) return head;
      areaId = areaById.get(areaId)?.parent_id ?? null;
    }
    return undefined;
  };
  const teamOf = (p: Person) => {
    const team = new Map<number, Person>();
    for (const x of appearances) if (x.id !== p.id && !team.has(x.id) && managerOf(x)?.id === p.id) team.set(x.id, x);
    return [...team.values()];
  };

  /**
   * Áreas a cargo de una persona: las que dependen del área que dirige. Si una de ellas
   * no tiene responsable (o es la misma persona), se incluyen también las que cuelgan de ella
   * (un solo nivel más). Los grupos en fila aparte van al final.
   */
  const areasUnder = (p: Person): { area: Area; depth: number; head?: Person }[] => {
    const out: { area: Area; depth: number; head?: Person }[] = [];
    const own = appearances.filter((x) => x.id === p.id && x.is_head && headOf(x.area_id)?.id === p.id).map((x) => x.area_id);
    const seen = new Set<number>();
    const walk = (parent: number, depth: number) => {
      const kids = (childAreas.get(parent) ?? []).slice().sort((a, b) => Number(!!a.aside) - Number(!!b.aside) || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      for (const area of kids) {
        if (seen.has(area.id)) continue;
        seen.add(area.id);
        const head = headOf(area.id);
        out.push({ area, depth, head });
        if (depth === 0 && (!head || head.id === p.id)) walk(area.id, depth + 1);
      }
    };
    own.sort((a, b) => ancestors(a).length - ancestors(b).length);
    for (const id of own) if (!seen.has(id)) walk(id, 0);
    // Responsables que le reportan directamente aunque su área esté en otra rama
    for (const t of teamOf(p)) {
      const area = areaById.get(t.area_id);
      if (!t.is_head || !area || seen.has(area.id) || own.includes(area.id)) continue;
      seen.add(area.id);
      out.push({ area, depth: 0, head: t });
    }
    return out;
  };

  return { areasUnder, areaById, personById, appearances, appearancesOf, peopleByArea, childAreas, total, ancestors, headOf, managerOf, teamOf };
}

export type OrgIndex = ReturnType<typeof indexOrg>;

export type PNode = { p: Person; children: PNode[] };

/**
 * Árbol de personas dentro de un área. Quien no reporta a nadie del área
 * se ubica debajo del jefe del área (si lo hay).
 */
export function peopleTree(list: Person[]): PNode[] {
  const ids = new Set(list.map((p) => p.id));
  const nodes = new Map(list.map((p) => [p.id, { p, children: [] as PNode[] }]));
  let roots: PNode[] = [];
  for (const p of list) {
    const node = nodes.get(p.id)!;
    if (p.reports_to != null && p.reports_to !== p.id && ids.has(p.reports_to)) nodes.get(p.reports_to)!.children.push(node);
    else roots.push(node);
  }
  const heads = roots.filter((r) => r.p.is_head);
  if (heads.length) {
    heads[0].children.push(...roots.filter((r) => !r.p.is_head));
    roots = heads;
  }
  const sort = (arr: PNode[]) => {
    arr.sort((a, b) => b.p.is_head - a.p.is_head || a.p.sort_order - b.p.sort_order || a.p.name.localeCompare(b.p.name));
    arr.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}
