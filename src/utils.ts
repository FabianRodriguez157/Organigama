export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  // Nombre + primer apellido (en nombres de 3+ palabras el penúltimo suele ser el apellido paterno)
  const last = parts.length >= 3 ? parts[parts.length - 2] : parts[parts.length - 1];
  return (parts[0][0] + (parts.length > 1 ? last[0] : '')).toUpperCase();
}

function channel(c: number) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Devuelve texto oscuro o blanco según el color de fondo. */
export function readableText(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  return l > 0.4 ? '#0f172a' : '#ffffff';
}

export const PALETTE = [
  '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0891b2',
  '#ca8a04', '#dc2626', '#4f46e5', '#0d9488', '#9333ea', '#475569',
];

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
