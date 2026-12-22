import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Check, Download, FileUp, Loader2, Pencil, Search, UserPlus, X } from 'lucide-react';
import { headLabel, type OrgData, type Person } from '../types';
import { api } from '../api';
import { downloadContactsTemplate, parseContacts, type ContactRow } from '../excel';
import { norm } from '../utils';
import Avatar from '../components/Avatar';
import { useUi } from '../components/ui';
import { areaOptions } from './forms';

type Field = 'phone' | 'email';
type Filter = 'all' | 'no-email' | 'no-phone';
type Change = { name: string; area: string; phone?: { from: string; to: string }; email?: { from: string; to: string } };
type Result = { rowsRead: number; updated: number; unchanged: number; changes: Change[]; notFound: string[]; warnings: string[] };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PeopleAdmin({
  data,
  reload,
  onEdit,
  onAdd,
}: {
  data: OrgData;
  reload: () => Promise<void>;
  onEdit: (p: Person) => void;
  onAdd: () => void;
}) {
  const { toast } = useUi();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<'' | 'template' | 'read' | 'import'>('');
  const [file, setFile] = useState<{ name: string; rows: ContactRow[]; result: Result } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  /** Todas las personas, en el orden del organigrama. */
  const people = useMemo(() => {
    const order = new Map(areaOptions(data.areas).map(({ area }, i) => [area.id, i]));
    return data.people
      .slice()
      .sort((a, b) => (order.get(a.area_id) ?? 0) - (order.get(b.area_id) ?? 0) || b.is_head - a.is_head || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  }, [data]);
  const noEmail = people.filter((p) => !p.email).length;
  const noPhone = people.filter((p) => !p.phone).length;

  // La lista se decide al filtrar o buscar, no al guardar: así una fila no desaparece mientras se escribe en ella
  const extraAreas = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const x of data.placements ?? []) m.set(x.person_id, [...(m.get(x.person_id) ?? []), areaById.get(x.area_id)?.name ?? '']);
    return m;
  }, [data.placements, areaById]);
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const total = people.length;
  const visibleIds = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    return new Set(
      peopleRef.current
        .filter((p) => (filter === 'no-email' ? !p.email : filter === 'no-phone' ? !p.phone : true))
        .filter((p) => {
          const hay = norm(`${p.name} ${p.position} ${areaById.get(p.area_id)?.name ?? ''} ${extraAreas.get(p.id)?.join(' ') ?? ''} ${p.email} ${p.phone}`);
          return words.every((w) => hay.includes(w));
        })
        .map((p) => p.id),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, total]);
  const shown = people.filter((p) => visibleIds.has(p.id));

  const emailOwners = useMemo(() => {
    const m = new Map<string, Person[]>();
    for (const p of data.people) if (p.email) m.set(p.email.toLowerCase(), [...(m.get(p.email.toLowerCase()) ?? []), p]);
    return m;
  }, [data.people]);

  const save = async (p: Person, field: Field, value: string) => {
    await api(`/people/${p.id}/contact`, { method: 'PATCH', body: { [field]: value } });
    await reload();
  };

  const template = async () => {
    setBusy('template');
    try {
      await downloadContactsTemplate(people.map((p) => ({ ...p, area: areaById.get(p.area_id)?.name ?? '' })));
    } catch (e) {
      toast((e as Error).message || 'No se pudo generar el archivo', 'error');
    } finally {
      setBusy('');
    }
  };

  const onFile = async (f?: File | null) => {
    if (!f) return;
    setBusy('read');
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('El archivo debe ser un Excel .xlsx');
      const rows = await parseContacts(f);
      if (!rows.length) throw new Error('El archivo no tiene personas debajo de los encabezados.');
      const result = await api<Result>('/people/contacts', { method: 'POST', body: { rows, dryRun: true } });
      setFile({ name: f.name, rows, result });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const doImport = async () => {
    if (!file) return;
    setBusy('import');
    try {
      const r = await api<Result>('/people/contacts', { method: 'POST', body: { rows: file.rows, dryRun: false } });
      toast(`Contactos actualizados: ${r.updated} ${r.updated === 1 ? 'persona' : 'personas'}`);
      setFile(null);
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  /** Enter o flechas: pasa a la misma columna de otra fila (al salir de la celda se guarda). */
  const move = (e: KeyboardEvent<HTMLInputElement>, field: Field) => {
    const step = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const cells = [...document.querySelectorAll<HTMLInputElement>(`.people-table input[data-field="${field}"]`)];
    const target = cells[cells.indexOf(e.currentTarget) + step];
    if (target) {
      target.focus();
      target.select();
    } else e.currentTarget.blur();
  };

  const filters: { value: Filter; label: string; n: number }[] = [
    { value: 'all', label: 'Todos', n: people.length },
    { value: 'no-email', label: 'Sin correo', n: noEmail },
    { value: 'no-phone', label: 'Sin teléfono', n: noPhone },
  ];

  return (
    <div className="admin-page people-page">
      <section className="panel-card people-card">
        <div className="people-tools">
          <label className="people-search">
            <Search size={17} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, cargo o área…" aria-label="Buscar personas" />
          </label>
          <div className="seg" role="group" aria-label="Filtrar personas">
            {filters.map((f) => (
              <button key={f.value} type="button" className={filter === f.value ? 'on' : ''} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
                {f.label} ({f.n})
              </button>
            ))}
          </div>
          <span className="grow" />
          <button className="btn soft" onClick={template} disabled={!!busy || !people.length}>
            {busy === 'template' ? <Loader2 className="spin" size={17} /> : <Download size={17} />} Descargar plantilla
          </button>
          <button className="btn soft" onClick={() => inputRef.current?.click()} disabled={!!busy || !people.length}>
            {busy === 'read' ? <Loader2 className="spin" size={17} /> : <FileUp size={17} />} Subir Excel
          </button>
          <button className="btn primary" onClick={onAdd}>
            <UserPlus size={17} /> Agregar persona
          </button>
          <input ref={inputRef} type="file" accept=".xlsx" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        <p className="hint">
          Escribe directamente en la tabla: se guarda solo al salir de la celda. Con <kbd>Enter</kbd> pasas a la persona de abajo.
          La plantilla de Excel ya trae los nombres; solo llena teléfono y correo, y súbela.
        </p>

        <div className="people-table-wrap">
          <table className="people-table">
            <thead>
              <tr>
                <th>Persona</th>
                <th>Área</th>
                <th>Teléfono</th>
                <th>Correo</th>
                <th aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const area = areaById.get(p.area_id);
                const twin = p.email ? emailOwners.get(p.email.toLowerCase())?.find((x) => x.id !== p.id) : undefined;
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="people-who">
                        <Avatar name={p.name} color={area?.color ?? '#5d6670'} size={34} />
                        <span>
                          <strong>{p.name}</strong>
                          <small title={p.position}>{p.position || headLabel(p) || 'Sin cargo'}</small>
                        </span>
                      </div>
                    </td>
                    <td className="people-area">
                      <span className="dot" style={{ background: area?.color }} /> {area?.name}
                      {extraAreas.has(p.id) && <small title={extraAreas.get(p.id)!.join('\n')}>y {extraAreas.get(p.id)!.length} más</small>}
                    </td>
                    <td>
                      <Cell person={p} field="phone" onSave={save} onMove={move} />
                    </td>
                    <td>
                      <Cell person={p} field="email" onSave={save} onMove={move} note={twin && `También lo tiene ${twin.name}`} />
                    </td>
                    <td>
                      <button className="icon-btn" onClick={() => onEdit(p)} title="Editar todos sus datos" aria-label={`Editar a ${p.name}`}>
                        <Pencil size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!shown.length && (
            <p className="people-empty">
              {!people.length ? 'Todavía no hay personas registradas.' : q ? 'Nadie coincide con la búsqueda.' : '¡Listo! No falta ninguno.'}
            </p>
          )}
        </div>
      </section>

      <AnimatePresence>
        {file && (
          <motion.div className="modal-wrap" key="contacts" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="modal-backdrop" onClick={() => !busy && setFile(null)} />
            <motion.div className="contacts-box" role="dialog" aria-modal="true" aria-label="Vista previa de contactos" initial={{ scale: 0.95, y: 12 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.97, y: 6 }}>
              <Preview file={file} busy={busy === 'import'} onCancel={() => setFile(null)} onConfirm={doImport} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Celda editable: guarda al salir, Escape deshace. */
function Cell({
  person,
  field,
  note,
  onSave,
  onMove,
}: {
  person: Person;
  field: Field;
  note?: string;
  onSave: (p: Person, field: Field, value: string) => Promise<void>;
  onMove: (e: KeyboardEvent<HTMLInputElement>, field: Field) => void;
}) {
  const stored = person[field];
  const [value, setValue] = useState(stored);
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [error, setError] = useState('');
  const latest = useRef(stored); // último valor guardado o enviado

  // Si cambió por fuera (p. ej. al importar), se muestra el valor nuevo
  useEffect(() => {
    if (latest.current === stored) return;
    latest.current = stored;
    setValue(stored);
    setError('');
  }, [stored]);
  useEffect(() => {
    if (state !== 'saved') return;
    const t = setTimeout(() => setState(''), 1800);
    return () => clearTimeout(t);
  }, [state]);

  const commit = async () => {
    const v = value.trim();
    if (v !== value) setValue(v);
    if (v === latest.current) return setError('');
    if (field === 'email' && v && !EMAIL.test(v)) return setError('Correo no válido, no se guardó');
    const before = latest.current;
    latest.current = v;
    setError('');
    setState('saving');
    try {
      await onSave(person, field, v);
      setState('saved');
    } catch (e) {
      latest.current = before;
      setState('');
      setError((e as Error).message);
    }
  };

  return (
    <div className={`people-cell ${error ? 'bad' : ''}`}>
      <input
        data-field={field}
        type={field === 'email' ? 'email' : 'tel'}
        value={value}
        maxLength={field === 'email' ? 160 : 40}
        placeholder={field === 'email' ? 'Agregar correo' : 'Agregar teléfono'}
        aria-label={`${field === 'email' ? 'Correo' : 'Teléfono'} de ${person.name}`}
        aria-invalid={!!error}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setValue(latest.current);
            setError('');
          } else onMove(e, field);
        }}
      />
      {state === 'saving' && <Loader2 className="spin" size={15} />}
      {state === 'saved' && <Check className="ok" size={16} aria-label="Guardado" />}
      {error ? <small className="err">{error}</small> : note && <small>{note}</small>}
    </div>
  );
}

function Preview({
  file,
  busy,
  onCancel,
  onConfirm,
}: {
  file: { name: string; result: Result };
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const r = file.result;
  const issues = [...r.notFound.map((n) => `${n} — no está en el organigrama`), ...r.warnings];
  const diff = (c?: { from: string; to: string }) =>
    !c ? <span className="muted">—</span> : c.from ? <><s>{c.from}</s> <ArrowRight size={12} /> <strong>{c.to}</strong></> : <strong>{c.to}</strong>;
  return (
    <>
      <div className="contacts-head">
        <div>
          <h2>Revisar antes de guardar</h2>
          <p className="muted">
            {file.name} · {r.updated} {r.updated === 1 ? 'persona cambia' : 'personas cambian'} · {r.unchanged} sin cambios
            {r.notFound.length > 0 && ` · ${r.notFound.length} no encontradas`}
          </p>
        </div>
        <button className="icon-btn" onClick={onCancel} aria-label="Cerrar" disabled={busy}>
          <X size={18} />
        </button>
      </div>
      <div className="contacts-body">
        {issues.length > 0 && (
          <div className="msg-box warn">
            <div className="msg-title">
              <AlertTriangle size={17} /> {issues.length} {issues.length === 1 ? 'aviso' : 'avisos'} (lo demás sí se guarda)
            </div>
            <ul>
              {issues.slice(0, 50).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
              {issues.length > 50 && <li>… y {issues.length - 50} más.</li>}
            </ul>
          </div>
        )}
        {r.changes.length ? (
          <div className="preview-table-wrap">
            <table className="preview-table">
              <thead>
                <tr>
                  <th>Persona</th>
                  <th>Área</th>
                  <th>Teléfono</th>
                  <th>Correo</th>
                </tr>
              </thead>
              <tbody>
                {r.changes.map((c, i) => (
                  <tr key={i}>
                    <td>{c.name}</td>
                    <td>{c.area}</td>
                    <td>{diff(c.phone)}</td>
                    <td>{diff(c.email)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="people-empty">El archivo no trae teléfonos ni correos nuevos.</p>
        )}
      </div>
      <div className="contacts-foot">
        <button className="btn ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
        <button className="btn primary" onClick={onConfirm} disabled={busy || !r.updated}>
          {busy ? <Loader2 className="spin" size={17} /> : <Check size={17} />} Guardar {r.updated || ''}
        </button>
      </div>
    </>
  );
}
