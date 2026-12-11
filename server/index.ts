import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, ensureAdmin, getSettings, rootDir, tx } from './db.ts';
import { hashPassword, newToken, sha256, verifyPassword } from './auth.ts';
import { runImport } from './import.ts';

const PORT = Number(process.env.API_PORT ?? 3001);
const SESSION_HOURS = 12;
const COOKIE = 'org_session';
// SESSION_COOKIE_SECURE=true fuerza la cookie Secure (siempre que se entre por HTTPS, p. ej. Cloudflare).
const FORCE_SECURE = /^(1|true|yes)$/i.test(process.env.SESSION_COOKIE_SECURE ?? '');

type SessionUser = { id: number; username: string; name: string; role: 'admin' | 'viewer' };
type AuthedRequest = Request<any> & { user: SessionUser };

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

ensureAdmin();

const app = express();
app.disable('x-powered-by');
// Detrás de un proxy inverso (Nginx, IIS, Caddy...): TRUST_PROXY=1 para que la IP del cliente
// y HTTPS se detecten bien (límite de intentos de login y cookie Secure).
if (process.env.TRUST_PROXY) {
  const v = process.env.TRUST_PROXY;
  app.set('trust proxy', /^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v);
}
const smallJson = express.json({ limit: '1mb' });
const bigJson = express.json({ limit: '20mb' });
app.use((req, res, next) => (req.path === '/api/import' ? bigJson : smallJson)(req, res, next));

/* ---------------------------------------------------------------- helpers */

function parseCookies(header?: string) {
  const out: Record<string, string> = {};
  header?.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function currentUser(req: Request): SessionUser | undefined {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return undefined;
  return db
    .prepare(
      `SELECT u.id, u.username, u.name, u.role FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), Date.now()) as SessionUser | undefined;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  if (!user) {
    res.status(401).json({ error: 'Tu sesión expiró. Vuelve a ingresar.' });
    return;
  }
  (req as unknown as AuthedRequest).user = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if ((req as unknown as AuthedRequest).user.role !== 'admin') {
      res.status(403).json({ error: 'Solo los administradores pueden hacer esto.' });
      return;
    }
    next();
  });
}

const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown, fallback = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : fallback);
function optId(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Identificador no válido');
  return n;
}
const exists = (table: 'areas' | 'people' | 'users', id: number) =>
  !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);

/** ¿Asignar `newParent` como padre de `id` crearía un ciclo? */
function wouldCycle(table: 'areas' | 'people', column: 'parent_id' | 'reports_to', id: number, newParent: number | null) {
  let cur = newParent;
  const seen = new Set<number>();
  while (cur != null) {
    if (cur === id || seen.has(cur)) return true;
    seen.add(cur);
    const row = db.prepare(`SELECT ${column} AS p FROM ${table} WHERE id = ?`).get(cur) as { p: number | null } | undefined;
    cur = row?.p ?? null;
  }
  return false;
}

/* ------------------------------------------------------------------- auth */

const failures = new Map<string, { n: number; until: number }>();

app.get('/api/public/settings', (_req, res) => {
  res.json({ company_name: getSettings().company_name });
});

app.post('/api/auth/login', (req, res) => {
  const username = text(req.body?.username, 80);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const key = `${req.ip}|${username.toLowerCase()}`;
  const f = failures.get(key);
  if (f && f.n >= 5 && f.until > Date.now()) {
    throw new HttpError(429, 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.');
  }
  const row = db
    .prepare('SELECT id, username, name, role, password_hash FROM users WHERE username = ?')
    .get(username) as (SessionUser & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    const prev = f && f.until > Date.now() ? f.n : 0;
    failures.set(key, { n: prev + 1, until: Date.now() + 15 * 60_000 });
    throw new HttpError(401, 'Usuario o contraseña incorrectos');
  }
  failures.delete(key);

  const token = newToken();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token), row.id, Date.now() + SESSION_HOURS * 3_600_000,
  );
  const secure = FORCE_SECURE || req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure}`);
  const { password_hash: _ignored, ...user } = row;
  res.json({ user });
});

app.post('/api/auth/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${FORCE_SECURE || req.secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: currentUser(req) ?? null });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const user = (req as unknown as AuthedRequest).user;
  const current = typeof req.body?.current === 'string' ? req.body.current : '';
  const next = typeof req.body?.next === 'string' ? req.body.next : '';
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as { password_hash: string };
  if (!verifyPassword(current, row.password_hash)) throw new HttpError(400, 'La contraseña actual no es correcta');
  if (next.length < 8) throw new HttpError(400, 'La nueva contraseña debe tener al menos 8 caracteres');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
  res.json({ ok: true });
});

/* -------------------------------------------------------------- organigrama */

app.get('/api/org', requireAuth, (_req, res) => {
  const areas = db.prepare('SELECT * FROM areas ORDER BY sort_order, name').all();
  const people = db.prepare('SELECT * FROM people ORDER BY is_head DESC, sort_order, name').all();
  res.json({ areas, people, settings: getSettings() });
});

function areaInput(body: any, id?: number) {
  const name = text(body?.name, 120);
  if (!name) throw new HttpError(400, 'El nombre del área es obligatorio');
  const parent_id = optId(body?.parent_id);
  if (parent_id != null && !exists('areas', parent_id)) throw new HttpError(400, 'El área superior no existe');
  if (id != null && wouldCycle('areas', 'parent_id', id, parent_id)) {
    throw new HttpError(400, 'Un área no puede quedar dentro de sí misma ni de sus subáreas');
  }
  const color = typeof body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : '#2563eb';
  return { name, description: text(body?.description, 500), color, parent_id, sort_order: int(body?.sort_order) };
}

app.post('/api/areas', requireAdmin, (req, res) => {
  const a = areaInput(req.body);
  const r = db
    .prepare('INSERT INTO areas (parent_id, name, description, color, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(a.parent_id, a.name, a.description, a.color, a.sort_order);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

app.put('/api/areas/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (!exists('areas', id)) throw new HttpError(404, 'El área no existe');
  const a = areaInput(req.body, id);
  db.prepare('UPDATE areas SET parent_id = ?, name = ?, description = ?, color = ?, sort_order = ? WHERE id = ?').run(
    a.parent_id, a.name, a.description, a.color, a.sort_order, id,
  );
  res.json({ id });
});

app.delete('/api/areas/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  const { subs } = db.prepare('SELECT COUNT(*) AS subs FROM areas WHERE parent_id = ?').get(id) as { subs: number };
  const { ppl } = db.prepare('SELECT COUNT(*) AS ppl FROM people WHERE area_id = ?').get(id) as { ppl: number };
  if (subs > 0 || ppl > 0) {
    throw new HttpError(409, `No se puede eliminar: el área tiene ${subs} subárea(s) y ${ppl} persona(s). Muévelas o elimínalas primero.`);
  }
  db.prepare('DELETE FROM areas WHERE id = ?').run(id);
  res.json({ ok: true });
});

function personInput(body: any, id?: number) {
  const name = text(body?.name, 120);
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  const area_id = optId(body?.area_id);
  if (area_id == null || !exists('areas', area_id)) throw new HttpError(400, 'Selecciona un área válida');
  const reports_to = optId(body?.reports_to);
  if (reports_to != null && !exists('people', reports_to)) throw new HttpError(400, 'La persona a la que reporta no existe');
  if (id != null && wouldCycle('people', 'reports_to', id, reports_to)) {
    throw new HttpError(400, 'Esa relación de reporte formaría un ciclo');
  }
  const email = text(body?.email, 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'El correo no tiene un formato válido');
  return {
    name,
    area_id,
    reports_to,
    position: text(body?.position, 160),
    phone: text(body?.phone, 40),
    extension: text(body?.extension, 20),
    email,
    is_head: body?.is_head ? 1 : 0,
    sort_order: int(body?.sort_order),
  };
}

app.post('/api/people', requireAdmin, (req, res) => {
  const p = personInput(req.body);
  const r = db
    .prepare(
      `INSERT INTO people (area_id, reports_to, name, position, phone, extension, email, is_head, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(p.area_id, p.reports_to, p.name, p.position, p.phone, p.extension, p.email, p.is_head, p.sort_order);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

app.put('/api/people/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (!exists('people', id)) throw new HttpError(404, 'La persona no existe');
  const p = personInput(req.body, id);
  db.prepare(
    `UPDATE people SET area_id = ?, reports_to = ?, name = ?, position = ?, phone = ?, extension = ?,
     email = ?, is_head = ?, sort_order = ? WHERE id = ?`,
  ).run(p.area_id, p.reports_to, p.name, p.position, p.phone, p.extension, p.email, p.is_head, p.sort_order, id);
  res.json({ id });
});

app.delete('/api/people/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM people WHERE id = ?').run(optId(req.params.id));
  res.json({ ok: true });
});

app.put('/api/settings', requireAdmin, (req, res) => {
  const company = text(req.body?.company_name, 120);
  if (!company) throw new HttpError(400, 'El nombre de la empresa es obligatorio');
  db.prepare("UPDATE settings SET value = ? WHERE key = 'company_name'").run(company);
  res.json(getSettings());
});

/* ------------------------------------------------------- limpiar organigrama */

/**
 * scope "demo": quita solo los datos de ejemplo. Si alguien real quedó dentro de
 * un área de ejemplo, esa área se conserva para no perder a esa persona.
 * scope "all": borra todas las áreas y personas (los usuarios no se tocan).
 */
app.post('/api/org/clear', requireAdmin, (req, res) => {
  const scope = req.body?.scope === 'all' ? 'all' : 'demo';
  const result = tx(() => {
    if (scope === 'all') {
      const { a } = db.prepare('SELECT COUNT(*) AS a FROM areas').get() as { a: number };
      const { p } = db.prepare('SELECT COUNT(*) AS p FROM people').get() as { p: number };
      db.exec('DELETE FROM people; UPDATE areas SET parent_id = NULL; DELETE FROM areas;');
      return { areasDeleted: a, peopleDeleted: p, areasKept: 0 };
    }
    const peopleDeleted = Number(db.prepare('DELETE FROM people WHERE is_demo = 1').run().changes);
    // Borra áreas de ejemplo de abajo hacia arriba mientras queden vacías
    let areasDeleted = 0;
    for (;;) {
      const removed = Number(
        db.prepare(
          `DELETE FROM areas WHERE is_demo = 1
             AND NOT EXISTS (SELECT 1 FROM people p WHERE p.area_id = areas.id)
             AND NOT EXISTS (SELECT 1 FROM areas c WHERE c.parent_id = areas.id)`,
        ).run().changes,
      );
      if (!removed) break;
      areasDeleted += removed;
    }
    const { kept } = db.prepare('SELECT COUNT(*) AS kept FROM areas WHERE is_demo = 1').get() as { kept: number };
    // Las que se conservan pasan a ser datos reales
    db.prepare('UPDATE areas SET is_demo = 0 WHERE is_demo = 1').run();
    return { areasDeleted, peopleDeleted, areasKept: kept };
  });
  res.json(result);
});

/* --------------------------------------------------------- importar Excel */

app.post('/api/import', requireAdmin, (req, res) => {
  const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
  const dryRun = req.body?.dryRun !== false;
  res.json(runImport(req.body?.rows, mode, dryRun, req.body?.columns));
});

/* ---------------------------------------------------------------- usuarios */

const adminCount = () => (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;

app.get('/api/users', requireAdmin, (_req, res) => {
  res.json(db.prepare('SELECT id, username, name, role, created_at FROM users ORDER BY role, name').all());
});

app.post('/api/users', requireAdmin, (req, res) => {
  const username = text(req.body?.username, 60);
  const name = text(req.body?.name, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role === 'admin' ? 'admin' : 'viewer';
  if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username)) {
    throw new HttpError(400, 'El usuario debe tener 3 o más caracteres (letras, números, punto, guion)');
  }
  if (!name) throw new HttpError(400, 'El nombre es obligatorio');
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'Ese usuario ya existe');
  const r = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)').run(
    username, name, hashPassword(password), role,
  );
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

app.put('/api/users/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  const current = db.prepare('SELECT role FROM users WHERE id = ?').get(id) as { role: string } | undefined;
  if (!current) throw new HttpError(404, 'El usuario no existe');
  const name = text(req.body?.name, 120);
  const role = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'viewer' ? 'viewer' : current.role;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (current.role === 'admin' && role !== 'admin' && adminCount() <= 1) {
    throw new HttpError(400, 'Debe quedar al menos un administrador');
  }
  if (password && password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres');
  tx(() => {
    if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    if (password) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  });
  res.json({ id });
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (id === (req as unknown as AuthedRequest).user.id) throw new HttpError(400, 'No puedes eliminar tu propio usuario');
  const row = db.prepare('SELECT role FROM users WHERE id = ?').get(id) as { role: string } | undefined;
  if (row?.role === 'admin' && adminCount() <= 1) throw new HttpError(400, 'Debe quedar al menos un administrador');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

/* ------------------------------------------- frontend compilado (producción) */

const dist = path.join(rootDir, 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method === 'GET') res.sendFile(path.join(dist, 'index.html'));
    else next();
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`  Organigrama API escuchando en http://localhost:${PORT}`);
});
