export type Area = {
  id: number;
  parent_id: number | null;
  name: string;
  description: string;
  color: string;
  sort_order: number;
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
  sort_order: number;
  is_demo?: number;
};

export type User = { id: number; username: string; name: string; role: 'admin' | 'viewer' };

export type OrgData = { areas: Area[]; people: Person[]; settings: { company_name: string } };

export type Rect = { x: number; y: number; w: number; h: number };
