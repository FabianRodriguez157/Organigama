import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { hashPassword } from './auth.ts';

export const rootDir = path.resolve(import.meta.dirname, '..');
export const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(rootDir, 'data'));
fs.mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'organigrama.db'));
db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'viewer')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES areas(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#2563eb',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY,
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  reports_to INTEGER REFERENCES people(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  extension TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  is_head INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
-- Otras áreas donde también aparece una persona, con su cargo en cada una
CREATE TABLE IF NOT EXISTS person_areas (
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  position TEXT NOT NULL DEFAULT '',
  is_head INTEGER NOT NULL DEFAULT 0,
  head_title TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (person_id, area_id)
);
CREATE INDEX IF NOT EXISTS idx_person_areas_area ON person_areas(area_id);
CREATE INDEX IF NOT EXISTS idx_people_area ON people(area_id);
CREATE INDEX IF NOT EXISTS idx_areas_parent ON areas(parent_id);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO settings (key, value) VALUES ('company_name', 'Mi Empresa');
`);

// Migración: columna que marca los datos de ejemplo (para poder quitarlos después)
for (const table of ['areas', 'people']) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === 'is_demo')) db.exec(`ALTER TABLE ${table} ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0`);
}

// Migración: área que muestra sus subáreas en una fila aparte (ej. las empresas del grupo)
{
  const cols = db.prepare('PRAGMA table_info(areas)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'aside')) db.exec('ALTER TABLE areas ADD COLUMN aside INTEGER NOT NULL DEFAULT 0');
}

// Migración: cuadros que no llevan personas (en el organigrama no se les muestra «0 personas»)
{
  const cols = db.prepare('PRAGMA table_info(areas)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'no_people')) db.exec('ALTER TABLE areas ADD COLUMN no_people INTEGER NOT NULL DEFAULT 0');
}
// Si a un cuadro sin personas se le agrega alguien, vuelve a ser un área normal
for (const [name, event] of [
  ['people_ins', 'INSERT ON people'],
  ['people_upd', 'UPDATE OF area_id ON people'],
  ['person_areas_ins', 'INSERT ON person_areas'],
]) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS area_has_people_${name} AFTER ${event}
    BEGIN UPDATE areas SET no_people = 0 WHERE id = NEW.area_id AND no_people = 1; END`);
}
/** Condición SQL: el área no tiene a nadie, ni como área principal ni como adicional */
export const EMPTY_AREA = `NOT EXISTS (SELECT 1 FROM people p WHERE p.area_id = areas.id)
  AND NOT EXISTS (SELECT 1 FROM person_areas x WHERE x.area_id = areas.id)`;

// Migración: tipo de responsable (jefe, gerente, director, presidente) de quien está marcado como responsable
export const HEAD_TITLES = ['jefe', 'gerente', 'director', 'presidente'] as const;
export type HeadTitle = (typeof HEAD_TITLES)[number];
{
  const cols = db.prepare('PRAGMA table_info(people)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'head_title')) {
    db.exec(`ALTER TABLE people ADD COLUMN head_title TEXT NOT NULL DEFAULT ''`);
    db.exec(`UPDATE people SET head_title = 'jefe' WHERE is_head = 1`);
  }
}

/** Normaliza el tipo de responsable; si es responsable y no se indica, queda como "jefe". */
export function headTitle(isHead: number, value: unknown): HeadTitle | '' {
  if (!isHead) return '';
  const v = String(value ?? '').trim().toLowerCase();
  return (HEAD_TITLES as readonly string[]).includes(v) ? (v as HeadTitle) : 'jefe';
}

/** Logo de la empresa: un solo archivo  <DATA_DIR>/logo.<ext>  */
export const LOGO_EXTS = ['png', 'jpg', 'webp', 'svg'] as const;
export function logoPath(): string | null {
  for (const ext of LOGO_EXTS) {
    const p = path.join(dataDir, `logo.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const logo = logoPath();
  return {
    company_name: map.company_name ?? 'Mi Empresa',
    // ?v= cambia con cada logo nuevo, para que el navegador no muestre el anterior
    logo_url: logo ? `/api/public/logo?v=${Math.round(fs.statSync(logo).mtimeMs)}` : null,
  };
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Crea el administrador inicial la primera vez que arranca el sistema. */
export function ensureAdmin() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  if (n > 0) return;
  const password = process.env.ADMIN_PASSWORD || randomBytes(6).toString('base64url');
  db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)').run(
    'admin', 'Administrador', hashPassword(password), 'admin',
  );
  const file = path.join(dataDir, 'admin-inicial.txt');
  fs.writeFileSync(
    file,
    `Usuario: admin\nContraseña: ${password}\n\nCambia esta contraseña en Administración > Ajustes y luego borra este archivo.\n`,
  );
  console.log(`\n  Se creó el administrador inicial "admin".\n  Su contraseña está en: ${file}\n`);
}
