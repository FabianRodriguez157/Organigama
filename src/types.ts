export type Area = {
  id: number;
  parent_id: number | null;
  name: string;
  description: string;
  color: string;
  sort_order: number;
  /** 1 = no se dibuja como tarjeta: sus subáreas van en una fila aparte bajo el área superior */
  aside?: number;
  /** 1 = el cuadro no lleva personas: no se le muestra «0 personas» */
  no_people?: number;
  is_demo?: number;
};

export type Person = {
  id: number;
  area_id: number;
  reports_to: number | null;
  name: string;
  position: string;
  phone: string;
  extension: string;
  email: string;
  is_head: number;
  head_title?: HeadTitle | '';
  sort_order: number;
  is_demo?: number;
  /** 1 = es una aparición adicional (su área principal es otra) */
  extra?: number;
};

/** Otra área donde también aparece una persona, con su cargo ahí */
export type Placement = { person_id: number; area_id: number; position: string; is_head: number; head_title?: HeadTitle | ''; sort_order: number };

export type User = { id: number; username: string; name: string; role: 'admin' | 'viewer' };

export type OrgData = { areas: Area[]; people: Person[]; placements?: Placement[]; settings: Settings; demo?: DemoStatus };
/** Datos de ejemplo cargados (solo lo reciben los administradores) */
export type DemoStatus = { areas: number; people: number; hidden: boolean };
export type Settings = { company_name: string; logo_url: string | null };

export type Rect = { x: number; y: number; w: number; h: number };

/** Tipo de responsable de un área */
export type HeadTitle = 'jefe' | 'gerente' | 'director' | 'presidente';
export const HEAD_TITLES: { value: HeadTitle; label: string }[] = [
  { value: 'jefe', label: 'Jefe' },
  { value: 'gerente', label: 'Gerente' },
  { value: 'director', label: 'Director' },
  { value: 'presidente', label: 'Presidente' },
];
/** Etiqueta del responsable ("Gerente", "Director"...); vacío si no es responsable. */
/** Los cargos de una persona van separados por " · "; se muestran uno por línea. */
export const positionsOf = (position: string) => position.split(' · ').map((s) => s.trim()).filter(Boolean);

export function headLabel(p: { is_head: number; head_title?: string | null }): string {
  if (!p.is_head) return '';
  return HEAD_TITLES.find((h) => h.value === p.head_title)?.label ?? 'Jefe';
}
