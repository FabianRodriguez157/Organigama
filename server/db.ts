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
