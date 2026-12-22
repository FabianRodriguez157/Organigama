import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, db, EMPTY_AREA, ensureAdmin, getSettings, headTitle, LOGO_EXTS, logoPath, rootDir, tx } from './db.ts';
import { hashPassword, newToken, sha256, verifyPassword } from './auth.ts';
import { runImport } from './import.ts';
import { importContacts, validEmail } from './contacts.ts';
import { deleteDemo, demoHidden, demoStatus, loadDemo, setDemoHidden, visibleOrg } from './demo.ts';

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
const logoJson = express.json({ limit: '4mb' });
app.use((req, res, next) =>
  (req.path === '/api/import' || req.path === '/api/people/contacts' ? bigJson : req.path === '/api/settings/logo' ? logoJson : smallJson)(req, res, next),
);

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
  res.json(getSettings());
});

app.get('/api/public/logo', (_req, res) => {
  const file = logoPath();
  if (!file) throw new HttpError(404, 'No hay logo');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Un SVG podría traer scripts: se sirve aislado, sin poder ejecutar nada
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(file);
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

app.get('/api/org', requireAuth, (req, res) => {
  const { areas, people } = visibleOrg(
    db.prepare('SELECT * FROM areas ORDER BY sort_order, name').all() as any[],
    db.prepare('SELECT * FROM people ORDER BY is_head DESC, sort_order, name').all() as any[],
  );
  const ids = new Set(people.map((p) => p.id));
  const placements = (db.prepare('SELECT * FROM person_areas ORDER BY is_head DESC, sort_order').all() as any[]).filter((x) => ids.has(x.person_id));
  const isAdmin = (req as unknown as AuthedRequest).user.role === 'admin';
  res.json({ areas, people, placements, settings: getSettings(), ...(isAdmin && { demo: demoStatus() }) });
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
  return { name, description: text(body?.description, 500), color, parent_id, sort_order: int(body?.sort_order), aside: body?.aside ? 1 : 0, no_people: body?.no_people ? 1 : 0 };
}

app.post('/api/areas', requireAdmin, (req, res) => {
  const a = areaInput(req.body);
  const r = db
    .prepare('INSERT INTO areas (parent_id, name, description, color, sort_order, aside, no_people) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(a.parent_id, a.name, a.description, a.color, a.sort_order, a.aside, a.no_people);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

app.put('/api/areas/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (!exists('areas', id)) throw new HttpError(404, 'El área no existe');
  const a = areaInput(req.body, id);
  db.prepare('UPDATE areas SET parent_id = ?, name = ?, description = ?, color = ?, sort_order = ?, aside = ?, no_people = 0 WHERE id = ?').run(
    a.parent_id, a.name, a.description, a.color, a.sort_order, a.aside, id,
  );
  // Un área con gente registrada no puede quedar como «sin personas»
  if (a.no_people) db.prepare(`UPDATE areas SET no_people = 1 WHERE id = ? AND ${EMPTY_AREA}`).run(id);
  res.json({ id });
});

/** Marca de una vez varios cuadros como «sin personas» (se saltan los que tengan a alguien). */
app.post('/api/areas/no-people', requireAdmin, (req, res) => {
  const ids: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const mark = db.prepare(`UPDATE areas SET no_people = 1 WHERE id = ? AND no_people = 0 AND ${EMPTY_AREA}`);
  const marked = tx(() => ids.reduce<number>((n, id) => n + Number(mark.run(optId(id)).changes), 0));
  res.json({ marked });
});

app.delete('/api/areas/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  const { subs } = db.prepare('SELECT COUNT(*) AS subs FROM areas WHERE parent_id = ?').get(id) as { subs: number };
  const { ppl } = db
    .prepare('SELECT (SELECT COUNT(*) FROM people WHERE area_id = ?1) + (SELECT COUNT(*) FROM person_areas WHERE area_id = ?1) AS ppl')
    .get(id) as { ppl: number };
  if (subs > 0 || ppl > 0) {
    throw new HttpError(409, `No se puede eliminar: el área tiene ${subs} subárea(s) y ${ppl} persona(s). Muévelas o elimínalas primero.${demoHidden() ? ' (Se cuentan también los datos de ejemplo ocultos.)' : ''}`);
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
    head_title: headTitle(body?.is_head ? 1 : 0, body?.head_title),
    sort_order: int(body?.sort_order),
  };
}

type Placement = { area_id: number; position: string; is_head: number; head_title: string };

function placementInput(body: any, mainArea: number): Placement {
  const area_id = optId(body?.area_id);
  if (area_id == null || !exists('areas', area_id)) throw new HttpError(400, 'Selecciona un área válida');
  if (area_id === mainArea) throw new HttpError(400, 'Esa persona ya está en esa área');
  const is_head = body?.is_head ? 1 : 0;
  return { area_id, position: text(body?.position, 160), is_head, head_title: headTitle(is_head, body?.head_title) };
}

/** Otras áreas de la persona. Si el formulario no las envía, no se tocan. */
function placementsInput(body: any, mainArea: number): Placement[] | null {
  if (!Array.isArray(body?.placements)) return null;
  const list = (body.placements as unknown[]).slice(0, 100).map((x) => placementInput(x, mainArea));
  if (new Set(list.map((x) => x.area_id)).size !== list.length) throw new HttpError(400, 'Hay un área repetida en “También está en”');
  return list;
}

const insertPlacement = (personId: number, x: Placement, order: number) =>
  db
    .prepare('INSERT INTO person_areas (person_id, area_id, position, is_head, head_title, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
    .run(personId, x.area_id, x.position, x.is_head, x.head_title, order);

function savePlacements(personId: number, mainArea: number, list: Placement[] | null) {
  if (!list) {
    db.prepare('DELETE FROM person_areas WHERE person_id = ? AND area_id = ?').run(personId, mainArea);
    return;
  }
  db.prepare('DELETE FROM person_areas WHERE person_id = ?').run(personId);
  list.forEach((x, i) => insertPlacement(personId, x, i));
}

/** Agrega a alguien ya registrado a otra área, con el cargo que tiene ahí. */
app.post('/api/people/:id/areas', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  const person = db.prepare('SELECT area_id FROM people WHERE id = ?').get(id) as { area_id: number } | undefined;
  if (!person) throw new HttpError(404, 'La persona no existe');
  const x = placementInput(req.body, person.area_id);
  if (db.prepare('SELECT 1 FROM person_areas WHERE person_id = ? AND area_id = ?').get(id, x.area_id)) {
    throw new HttpError(400, 'Esa persona ya está en esa área');
  }
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM person_areas WHERE person_id = ?').get(id) as { n: number };
  insertPlacement(id, x, n);
  res.status(201).json({ id });
});

/**
 * Agrega varias personas a un área de una sola vez: nuevas, o ya registradas (person_id).
 * Si una fila tiene un error no se guarda ninguna.
 */
app.post('/api/people/batch', requireAdmin, (req, res) => {
  const area_id = optId(req.body?.area_id);
  if (area_id == null || !exists('areas', area_id)) throw new HttpError(400, 'Selecciona un área válida');
  const list = req.body?.people;
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Agrega al menos una persona');
  if (list.length > 500) throw new HttpError(400, 'Son demasiadas personas a la vez (máximo 500). Usa la pestaña Excel.');
  const added = tx(() => {
    // Quedan después de las que ya estaban, en el orden en que se escribieron
    let { n: order } = db
      .prepare('SELECT MAX(COALESCE((SELECT MAX(sort_order) FROM people WHERE area_id = ?1), 0), COALESCE((SELECT MAX(sort_order) FROM person_areas WHERE area_id = ?1), 0)) AS n')
      .get(area_id) as { n: number };
    list.forEach((row, i) => {
      try {
        order++;
        const id = optId(row?.person_id);
        if (id == null) {
          const p = personInput({ ...row, area_id, reports_to: null, sort_order: order });
          db.prepare(
            `INSERT INTO people (area_id, name, position, phone, extension, email, is_head, head_title, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(p.area_id, p.name, p.position, p.phone, p.extension, p.email, p.is_head, p.head_title, p.sort_order);
          return;
        }
        const person = db.prepare('SELECT area_id FROM people WHERE id = ?').get(id) as { area_id: number } | undefined;
        if (!person) throw new HttpError(404, 'La persona no existe');
        const x = placementInput({ ...row, area_id }, person.area_id);
        if (db.prepare('SELECT 1 FROM person_areas WHERE person_id = ? AND area_id = ?').get(id, area_id)) throw new HttpError(400, 'Esa persona ya está en esa área');
        insertPlacement(id, x, order);
      } catch (e) {
        if (e instanceof HttpError) throw new HttpError(e.status, `${text(row?.name, 120) || `Persona ${i + 1}`}: ${e.message}`);
        throw e;
      }
    });
    return list.length;
  });
  res.status(201).json({ added });
});

app.post('/api/people', requireAdmin, (req, res) => {
  const p = personInput(req.body);
  const places = placementsInput(req.body, p.area_id);
  const id = tx(() => {
    const r = db
      .prepare(
        `INSERT INTO people (area_id, reports_to, name, position, phone, extension, email, is_head, head_title, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(p.area_id, p.reports_to, p.name, p.position, p.phone, p.extension, p.email, p.is_head, p.head_title, p.sort_order);
    savePlacements(Number(r.lastInsertRowid), p.area_id, places);
    return Number(r.lastInsertRowid);
  });
  res.status(201).json({ id });
});

app.put('/api/people/:id', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (!exists('people', id)) throw new HttpError(404, 'La persona no existe');
  const p = personInput(req.body, id);
  const places = placementsInput(req.body, p.area_id);
  tx(() => {
    db.prepare(
      `UPDATE people SET area_id = ?, reports_to = ?, name = ?, position = ?, phone = ?, extension = ?,
       email = ?, is_head = ?, head_title = ?, sort_order = ? WHERE id = ?`,
    ).run(p.area_id, p.reports_to, p.name, p.position, p.phone, p.extension, p.email, p.is_head, p.head_title, p.sort_order, id);
    savePlacements(id, p.area_id, places);
  });
  res.json({ id });
});

/** Edición rápida: solo teléfono y/o correo, sin tocar el resto de sus datos. */
app.patch('/api/people/:id/contact', requireAdmin, (req, res) => {
  const id = optId(req.params.id)!;
  if (!exists('people', id)) throw new HttpError(404, 'La persona no existe');
  const phone = req.body?.phone === undefined ? null : text(req.body.phone, 40);
  const email = req.body?.email === undefined ? null : text(req.body.email, 160);
  if (email && !validEmail(email)) throw new HttpError(400, 'El correo no tiene un formato válido');
  db.prepare('UPDATE people SET phone = COALESCE(?, phone), email = COALESCE(?, email) WHERE id = ?').run(phone, email, id);
  res.json({ id });
});

/** Teléfonos y correos desde un Excel, para personas que ya existen. */
app.post('/api/people/contacts', requireAdmin, (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'El archivo no tiene filas válidas');
  if (rows.length > 20000) throw new HttpError(400, 'El archivo tiene demasiadas filas (máximo 20 000)');
  res.json(importContacts(rows, req.body?.dryRun !== false));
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

const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Reconoce el tipo de imagen por su contenido (no por lo que diga el navegador). */
function detectImage(buf: Buffer): (typeof LOGO_EXTS)[number] | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  const head = buf.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

function removeLogo() {
  for (const ext of LOGO_EXTS) fs.rmSync(path.join(dataDir, `logo.${ext}`), { force: true });
}

app.put('/api/settings/logo', requireAdmin, (req, res) => {
  const raw = typeof req.body?.data === 'string' ? req.body.data : '';
  const m = /^data:[\w.+/-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(raw);
  if (!m) throw new HttpError(400, 'Imagen no válida');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) throw new HttpError(400, 'La imagen está vacía');
  if (buf.length > LOGO_MAX_BYTES) throw new HttpError(400, 'El logo no puede pesar más de 2 MB');
  const ext = detectImage(buf);
  if (!ext) throw new HttpError(400, 'Formato no soportado. Usa PNG, JPG, WebP o SVG');
  removeLogo();
  fs.writeFileSync(path.join(dataDir, `logo.${ext}`), buf);
  res.json(getSettings());
});

app.delete('/api/settings/logo', requireAdmin, (_req, res) => {
  removeLogo();
  res.json(getSettings());
});

/* ------------------------------------------------------- limpiar organigrama */

/**
 * scope "demo": borra solo los datos de ejemplo. Si alguien real quedó dentro de
 * un área de ejemplo, esa área se conserva para no perder a esa persona.
 * scope "all": borra todas las áreas y personas (los usuarios no se tocan).
 */
app.post('/api/org/clear', requireAdmin, (req, res) => {
  const scope = req.body?.scope === 'all' ? 'all' : 'demo';
  const result = tx(() => {
    if (scope === 'demo') return deleteDemo();
    const { a } = db.prepare('SELECT COUNT(*) AS a FROM areas').get() as { a: number };
    const { p } = db.prepare('SELECT COUNT(*) AS p FROM people').get() as { p: number };
    db.exec('DELETE FROM people; UPDATE areas SET parent_id = NULL; DELETE FROM areas;');
    setDemoHidden(false);
    return { areasDeleted: a, peopleDeleted: p, areasKept: 0 };
  });
  res.json(result);
});

/** Datos de ejemplo: "hide" los oculta a todos, "show" los muestra, "load" los carga o repone desde cero. */
app.post('/api/demo', requireAdmin, (req, res) => {
  const action = req.body?.action;
  if (action === 'load') loadDemo();
  else if (action === 'hide' || action === 'show') setDemoHidden(action === 'hide');
  else throw new HttpError(400, 'Acción no válida');
  res.json(demoStatus());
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
