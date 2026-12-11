// Crea una copia consistente de la base de datos (aunque la app esté en uso).
// Uso:  npx tsx server/backup.ts [destino.db]
// Por defecto escribe en  <DATA_DIR>/respaldos/organigrama_AAAA-MM-DD.db
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(import.meta.dirname, '..', 'data'));
const source = path.join(dataDir, 'organigrama.db');
if (!fs.existsSync(source)) {
  console.error(`No existe la base de datos: ${source}`);
  process.exit(1);
}

const date = new Date().toISOString().slice(0, 10);
const dest = path.resolve(process.argv[2] ?? path.join(dataDir, 'respaldos', `organigrama_${date}.db`));
fs.mkdirSync(path.dirname(dest), { recursive: true });
if (fs.existsSync(dest)) fs.rmSync(dest);

const db = new DatabaseSync(source, { readOnly: true });
db.prepare('VACUUM INTO ?').run(dest);
db.close();
console.log(`Respaldo creado: ${dest} (${(fs.statSync(dest).size / 1024).toFixed(1)} KB)`);
