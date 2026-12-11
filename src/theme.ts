import { useSyncExternalStore } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'org-theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function read(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'light';
}

let pref: ThemePref = read();

export const resolvedTheme = () => (pref === 'system' ? (media.matches ? 'dark' : 'light') : pref);

function apply() {
  document.documentElement.dataset.theme = resolvedTheme();
  listeners.forEach((l) => l());
}

export function setThemePref(p: ThemePref) {
  pref = p;
  localStorage.setItem(KEY, p);
  apply();
}

media.addEventListener('change', () => pref === 'system' && apply());
apply();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Preferencia guardada en este navegador y tema efectivo (claro u oscuro). */
export function useTheme() {
  const p = useSyncExternalStore(subscribe, () => pref);
  const resolved = useSyncExternalStore(subscribe, resolvedTheme);
  return { pref: p, resolved, setPref: setThemePref };
}
