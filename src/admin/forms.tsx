import { useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { Check, FolderTree, Loader2, Plus, Save, Search, Trash2, UserPlus, UserRound, X } from 'lucide-react';
import { HEAD_TITLES, headLabel, type Area, type HeadTitle, type OrgData, type Person } from '../types';
import { api } from '../api';
import { PALETTE, norm } from '../utils';
import { useUi } from '../components/ui';
import Avatar from '../components/Avatar';

/** Lista de áreas con sangría según su nivel, para los selectores. */
export function areaOptions(areas: Area[], exclude?: number) {
  const byParent = new Map<number | null, Area[]>();
  const ids = new Set(areas.map((a) => a.id));
  for (const a of areas) {
    const p = a.parent_id != null && ids.has(a.parent_id) ? a.parent_id : null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(a);
  }
  const out: { area: Area; depth: number }[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const a of (byParent.get(parent) ?? []).sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name))) {
      if (a.id === exclude) continue; // tampoco se listan sus subáreas
      out.push({ area: a, depth });
      walk(a.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const indent = (d: number) => '   '.repeat(d) + (d ? '└ ' : '');

/* ------------------------------------------------------------------ Área */

export function AreaForm({
  data,
  item,
  parentId,
  onDone,
  onCancel,
}: {
  data: OrgData;
  item?: Area;
  parentId?: number | null;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const { toast, confirm } = useUi();
  const used = new Set(data.areas.map((a) => a.color));
  const [f, setF] = useState({
    name: item?.name ?? '',
    description: item?.description ?? '',
    color: item?.color ?? PALETTE.find((c) => !used.has(c)) ?? PALETTE[data.areas.length % PALETTE.length],
    parent_id: item ? item.parent_id : (parentId ?? data.areas.find((a) => a.parent_id == null)?.id ?? null),
    sort_order: item?.sort_order ?? 0,
    aside: !!item?.aside,
    no_people: !!item?.no_people,
  });
  const [busy, setBusy] = useState(false);
  const options = useMemo(() => areaOptions(data.areas, item?.id), [data.areas, item]);
  const peopleIn = item
    ? data.people.filter((p) => p.area_id === item.id).length + (data.placements ?? []).filter((x) => x.area_id === item.id).length
    : 0;
  const subsIn = item ? data.areas.filter((a) => a.parent_id === item.id).length : 0;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (item) await api(`/areas/${item.id}`, { method: 'PUT', body: f });
      else await api('/areas', { method: 'POST', body: f });
      onDone(item ? 'Área actualizada' : `Área “${f.name}” creada`);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!item) return;
    const ok = await confirm({
      title: `¿Eliminar el área “${item.name}”?`,
      message: 'Esta acción no se puede deshacer. Solo se pueden eliminar áreas sin personas ni subáreas.',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/areas/${item.id}`, { method: 'DELETE' });
      onDone('Área eliminada');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <form className="editor-card" onSubmit={save}>
      <div className="editor-title">
        <span className="editor-icon" style={{ background: f.color }}>
          <FolderTree size={20} />
        </span>
        <div>
          <h2>{item ? 'Editar área' : 'Nueva área'}</h2>
          <p>{item ? `${item.no_people && !peopleIn ? 'Sin personas' : `${peopleIn} ${peopleIn === 1 ? 'persona' : 'personas'}`} · ${subsIn} ${subsIn === 1 ? 'subárea' : 'subáreas'}` : 'Un departamento, gerencia o equipo que agrupa personas.'}</p>
        </div>
      </div>

      <label className="field">
        <span>Nombre del área *</span>
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ej. Recursos Humanos" autoFocus required />
      </label>

      <label className="field">
        <span>¿Dónde va? (área superior)</span>
        <select
          value={f.parent_id ?? ''}
          onChange={(e) => setF({ ...f, parent_id: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">— Nivel más alto (no depende de nadie) —</option>
          {options.map(({ area, depth }) => (
            <option key={area.id} value={area.id}>
              {indent(depth) + area.name}
            </option>
          ))}
        </select>
        <small className="hint">El área aparecerá en el mapa debajo del área que elijas.</small>
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={peopleIn > 0 || !f.no_people}
          disabled={peopleIn > 0}
          onChange={(e) => setF({ ...f, no_people: !e.target.checked })}
        />
        <span>
          Este cuadro lleva personas
          <small>
            {peopleIn > 0
              ? 'Ya tiene personas registradas. Para dejarlo sin personas, primero muévelas o elimínalas.'
              : 'Desmárcalo si solo es parte de la estructura: en el organigrama sale el nombre, sin «0 personas».'}
          </small>
        </span>
      </label>

      {f.parent_id != null && (
        <label className="check">
          <input type="checkbox" checked={f.aside} onChange={(e) => setF({ ...f, aside: e.target.checked })} />
          <span>
            Mostrar sus subáreas en una fila aparte
            <small>
              Para grupos como «Empresas del Grupo»: en el mapa sus subáreas salen en una fila propia, justo debajo del área
              superior, y esta área queda como el título de la fila.
            </small>
          </span>
        </label>
      )}

      <div className="field">
        <span>Color del grupo en el mapa</span>
        <div className="swatches">
          {PALETTE.map((c) => (
            <button
              type="button"
              key={c}
              className={`swatch ${f.color === c ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => setF({ ...f, color: c })}
              aria-label={`Color ${c}`}
            >
              {f.color === c && <Check size={14} />}
            </button>
          ))}
          <label className="swatch custom" title="Otro color">
            <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} />
          </label>
        </div>
      </div>

      <label className="field">
        <span>Descripción (opcional)</span>
        <textarea
          rows={2}
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
          placeholder="¿Qué hace esta área?"
        />
      </label>

      <label className="field narrow">
        <span>Orden</span>
        <input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} />
        <small className="hint">Menor número = más a la izquierda.</small>
      </label>

      <div className="editor-actions">
        {item && (
          <button type="button" className="btn danger-ghost" onClick={remove}>
            <Trash2 size={17} /> Eliminar
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onCancel}>
          <X size={17} /> Cancelar
        </button>
        <button className="btn primary" disabled={busy}>
          {busy ? <Loader2 className="spin" size={17} /> : <Save size={17} />} {item ? 'Guardar cambios' : 'Crear área'}
        </button>
      </div>
    </form>
  );
}

/* --------------------------------------------------------------- Persona */

type Place = { area_id: number; position: string; is_head: boolean; head_title: HeadTitle };

/** Selector de responsable en una sola lista: "No es responsable", Jefe, Gerente… */
function HeadSelect({ value, none = 'No es responsable', onChange }: { none?: string; value: Pick<Place, 'is_head' | 'head_title'>; onChange: (v: Pick<Place, 'is_head' | 'head_title'>) => void }) {
  return (
    <select
      aria-label="¿Es responsable de esa área?"
      value={value.is_head ? value.head_title : ''}
      onChange={(e) => onChange({ is_head: !!e.target.value, head_title: (e.target.value || 'jefe') as HeadTitle })}
    >
      <option value="">{none}</option>
      {HEAD_TITLES.map((h) => (
        <option key={h.value} value={h.value}>
          {h.label}
        </option>
      ))}
    </select>
  );
}

export type PersonMode = 'new' | 'many' | 'existing';
type AddAnother = (msg: string, areaId: number, mode: PersonMode) => void;
const added = (n: number, area?: string) => `${n === 1 ? '1 persona agregada' : `${n} personas agregadas`}${area ? ` a ${area}` : ''}`;

function AreaSelect({ data, value, onChange }: { data: OrgData; value: number; onChange: (id: number) => void }) {
  const options = useMemo(() => areaOptions(data.areas), [data.areas]);
  return (
    <label className="field">
      <span>¿A qué área las agregas? *</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map(({ area, depth }) => (
          <option key={area.id} value={area.id}>
            {indent(depth) + area.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Ids de quienes ya están en un área, como área principal o adicional */
const idsIn = (data: OrgData, area: number) =>
  new Set([...data.people.filter((p) => p.area_id === area).map((p) => p.id), ...(data.placements ?? []).filter((x) => x.area_id === area).map((x) => x.person_id)]);

type Row = { name: string; position: string; phone: string; email: string; is_head: boolean; head_title: HeadTitle; person_id: number | null };
const blankRow = (): Row => ({ name: '', position: '', phone: '', email: '', is_head: false, head_title: 'jefe', person_id: null });
const isFilled = (r: Row) => !!(r.name.trim() || r.position.trim() || r.phone.trim() || r.email.trim());
const CELLS = ['name', 'position', 'phone', 'email'] as const;
const CELL_LABEL = { name: 'Nombre completo', position: 'Cargo', phone: 'Teléfono', email: 'Correo' };

/** Tabla para registrar varias personas de una vez. Se puede pegar desde Excel. */
function ManyPeopleForm({
  data,
  area,
  setArea,
  rows,
  setRows,
  onAddAnother,
  onCancel,
}: {
  data: OrgData;
  area: number;
  setArea: (id: number) => void;
  rows: Row[];
  setRows: (r: Row[]) => void;
  onAddAnother: AddAnother;
  onCancel: () => void;
}) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const table = useRef<HTMLDivElement>(null);
  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  const byName = useMemo(() => new Map(data.people.map((p) => [norm(p.name.trim()), p])), [data.people]);
  const already = useMemo(() => idsIn(data, area), [data, area]);
  const filled = rows.filter(isFilled);

  /** Siempre queda una fila libre al final */
  const update = (list: Row[]) => setRows(isFilled(list[list.length - 1] ?? blankRow()) || !list.length ? [...list, blankRow()] : list);
  const setRow = (i: number, v: Partial<Row>) => update(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  const focusCell = (row: number, col: number) => table.current?.querySelector<HTMLInputElement>(`[data-cell="${row}-${col}"]`)?.focus();

  const paste = (e: ClipboardEvent, row: number, col: number) => {
    const lines = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    if (lines.length === 1 && lines[0].length === 1) return; // un solo dato: se pega normal
    e.preventDefault();
    if (/^(nombres?|nombre completo|apellidos y nombres|nombres y apellidos)$/.test(norm(lines[0][0].trim()))) lines.shift();
    const next = [...rows];
    lines
      .filter((l) => l.some((c) => c.trim()))
      .forEach((cells, k) => {
        const r = { ...(next[row + k] ?? blankRow()) };
        cells.forEach((c, m) => {
          const key = CELLS[col + m];
          if (!key) return;
          r[key] = c.trim();
          if (key === 'name') r.person_id = null;
        });
        next[row + k] = r;
      });
    update(next);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!filled.length) return toast('Escribe al menos una persona', 'error');
    const bad = rows.findIndex((r) => isFilled(r) && (!r.name.trim() || (!r.person_id && !r.position.trim())));
    if (bad >= 0) {
      const col = rows[bad].name.trim() ? 1 : 0;
      focusCell(bad, col);
      return toast(`Fila ${bad + 1}: falta el ${col ? 'cargo' : 'nombre'}`, 'error');
    }
    setBusy(true);
    try {
      const r = await api<{ added: number }>('/people/batch', { method: 'POST', body: { area_id: area, people: filled } });
      onAddAnother(added(r.added, areaById.get(area)?.name), area, 'many');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (
      filled.length &&
      !(await confirm({ title: '¿Salir sin guardar?', message: `Se perderá lo que escribiste (${filled.length === 1 ? '1 persona' : `${filled.length} personas`}).`, confirmText: 'Salir', danger: true }))
    )
      return;
    onCancel();
  };

  return (
    <form onSubmit={save}>
      <AreaSelect data={data} value={area} onChange={setArea} />
      <p className="hint many-hint">
        Una fila por persona. También puedes copiar las celdas en Excel (Nombre, Cargo, Teléfono, Correo) y pegarlas en la primera fila.
      </p>
      <div className="many" ref={table}>
        <div className="many-row many-head" aria-hidden="true">
          <span />
          <span>Nombre *</span>
          <span>Cargo *</span>
          <span>Teléfono</span>
          <span>Correo</span>
          <span>Responsable</span>
        </div>
        {rows.map((r, i) => {
          const same = r.name.trim() ? byName.get(norm(r.name.trim())) : undefined;
          return (
            <div key={i}>
              <div className="many-row">
                <span className="many-n">{i + 1}</span>
                {CELLS.map((k, c) => (
                  <input
                    key={k}
                    data-cell={`${i}-${c}`}
                    aria-label={`${CELL_LABEL[k]}, fila ${i + 1}`}
                    placeholder={r.person_id && k === 'position' ? same?.position : CELL_LABEL[k]}
                    value={r.person_id && c > 1 ? (same?.[k] ?? '') : r[k]}
                    disabled={!!r.person_id && c > 1}
                    autoFocus={i === 0 && c === 0}
                    type={k === 'email' ? 'email' : 'text'}
                    inputMode={k === 'phone' ? 'tel' : undefined}
                    onChange={(e) => setRow(i, { [k]: e.target.value, ...(k === 'name' && { person_id: null }) })}
                    onPaste={(e) => paste(e, i, c)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault(); // Enter baja a la fila siguiente, no guarda
                      focusCell(i + 1, c);
                    }}
                  />
                ))}
                <HeadSelect none={window.innerWidth <= 900 ? 'No es responsable' : 'No'} value={r} onChange={(v) => setRow(i, v)} />
                <button type="button" className="icon-btn" disabled={!isFilled(r)} onClick={() => update(rows.filter((_, j) => j !== i))} aria-label={`Quitar fila ${i + 1}`} title="Quitar fila">
                  <X size={16} />
                </button>
              </div>
              {same && (
                <p className="many-same">
                  {already.has(same.id) ? (
                    'Ya hay alguien con ese nombre en esta área.'
                  ) : r.person_id ? (
                    <>
                      Se agregará la misma persona de {areaById.get(same.area_id)?.name}.{' '}
                      <button type="button" className="link" onClick={() => setRow(i, { person_id: null })}>
                        No es la misma
                      </button>
                    </>
                  ) : (
                    <>
                      Ya está registrada en {areaById.get(same.area_id)?.name}.{' '}
                      <button type="button" className="link" onClick={() => setRow(i, { person_id: same.id })}>
                        Es la misma persona
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="editor-actions">
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={cancel}>
          <X size={17} /> Cerrar
        </button>
        <button className="btn primary" disabled={busy || !filled.length}>
          {busy ? <Loader2 className="spin" size={17} /> : <Save size={17} />}{' '}
          {filled.length > 1 ? `Guardar ${filled.length} personas` : 'Guardar'}
        </button>
      </div>
    </form>
  );
}

type Picked = { person: Person; position: string; is_head: boolean; head_title: HeadTitle };

/** Agrega a un área a personas que ya están registradas en otra, sin duplicar sus datos. */
function ExistingPersonForm({
  data,
  area,
  setArea,
  onAddAnother,
  onCancel,
}: {
  data: OrgData;
  area: number;
  setArea: (id: number) => void;
  onAddAnother: AddAnother;
  onCancel: () => void;
}) {
  const { toast } = useUi();
  const [q, setQ] = useState('');
  const [picks, setPicks] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  const already = useMemo(() => idsIn(data, area), [data, area]);
  const matches = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/);
    return data.people
      .filter((p) => {
        const s = norm(`${p.name} ${p.position} ${p.email} ${areaById.get(p.area_id)?.name ?? ''}`);
        return words.every((w) => s.includes(w));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [q, data.people, areaById]);
  const chosen = new Set(picks.map((x) => x.person.id));
  const remove = (id: number) => setPicks((l) => l.filter((x) => x.person.id !== id));
  const setPick = (id: number, v: Partial<Picked>) => setPicks((l) => l.map((x) => (x.person.id === id ? { ...x, ...v } : x)));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!picks.length) return;
    setBusy(true);
    try {
      const people = picks.map(({ person, ...x }) => ({ ...x, person_id: person.id, name: person.name }));
      const r = await api<{ added: number }>('/people/batch', { method: 'POST', body: { area_id: area, people } });
      onAddAnother(added(r.added, areaById.get(area)?.name), area, 'existing');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <AreaSelect
        data={data}
        value={area}
        onChange={(id) => {
          setArea(id);
          const there = idsIn(data, id);
          setPicks((l) => l.filter((x) => !there.has(x.person.id)));
        }}
      />

      {picks.length > 0 && (
        <div className="places">
          <span className="field-label">{picks.length === 1 ? '1 persona elegida' : `${picks.length} personas elegidas`}</span>
          {picks.map((x) => (
            <div className="place-row" key={x.person.id}>
              <span className="pick-text">
                <strong>{x.person.name}</strong>
                <small>{areaById.get(x.person.area_id)?.name}</small>
              </span>
              <input
                aria-label={`Cargo de ${x.person.name} en esta área`}
                value={x.position}
                onChange={(e) => setPick(x.person.id, { position: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                placeholder={x.person.position || 'Cargo en esta área'}
              />
              <HeadSelect value={x} onChange={(v) => setPick(x.person.id, v)} />
              <button type="button" className="icon-btn" onClick={() => remove(x.person.id)} aria-label={`Quitar a ${x.person.name}`} title="Quitar">
                <X size={17} />
              </button>
            </div>
          ))}
          <small className="hint">Escribe el cargo que tiene en esta área. Si lo dejas vacío, se muestra su cargo principal.</small>
        </div>
      )}

      <label className="field pick-search">
        <span>Busca y elige a una o varias personas *</span>
        <span className="pick-input">
          <Search size={16} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            placeholder="Nombre, cargo, correo o área…"
            autoFocus
          />
        </span>
      </label>
      <div className="pick-list">
        {matches.length === 0 && <p className="muted">Nadie coincide. Si no está registrada, usa “Persona nueva”.</p>}
        {matches.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`mini-person ${chosen.has(p.id) ? 'on' : ''}`}
            aria-pressed={chosen.has(p.id)}
            disabled={already.has(p.id)}
            onClick={() => (chosen.has(p.id) ? remove(p.id) : setPicks((l) => [...l, { person: p, position: '', is_head: false, head_title: 'jefe' }]))}
          >
            <Avatar name={p.name} color={areaById.get(p.area_id)?.color ?? '#64748b'} size={30} />
            <span>
              <strong>{p.name}</strong>
              <small>{already.has(p.id) ? 'Ya está en esta área' : `${p.position} · ${areaById.get(p.area_id)?.name ?? ''}`}</small>
            </span>
            {chosen.has(p.id) && <Check className="pick-check" size={18} />}
          </button>
        ))}
      </div>

      <div className="editor-actions">
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onCancel}>
          <X size={17} /> Cerrar
        </button>
        <button className="btn primary" disabled={busy || !picks.length}>
          {busy ? <Loader2 className="spin" size={17} /> : <Save size={17} />} {picks.length > 1 ? `Agregar ${picks.length} personas` : 'Agregar al área'}
        </button>
      </div>
    </form>
  );
}

export function PersonForm({
  data,
  item,
  areaId,
  mode: initialMode = 'new',
  onDone,
  onAddAnother,
  onCancel,
}: {
  data: OrgData;
  item?: Person;
  areaId?: number;
  onDone: (msg: string) => void;
  mode?: PersonMode;
  onAddAnother: AddAnother;
  onCancel: () => void;
}) {
  const { toast, confirm } = useUi();
  const [f, setF] = useState({
    name: item?.name ?? '',
    position: item?.position ?? '',
    area_id: item?.area_id ?? areaId ?? data.areas[0]?.id ?? 0,
    reports_to: item?.reports_to ?? null,
    is_head: !!item?.is_head,
    head_title: (item?.head_title || 'jefe') as HeadTitle,
    phone: item?.phone ?? '',
    email: item?.email ?? '',
    sort_order: item?.sort_order ?? 0,
  });
  const [mode, setMode] = useState<PersonMode>(initialMode);
  const [rows, setRows] = useState<Row[]>(() => Array.from({ length: 5 }, blankRow));
  const [places, setPlaces] = useState<Place[]>(() =>
    (data.placements ?? [])
      .filter((x) => x.person_id === item?.id)
      .map((x) => ({ area_id: x.area_id, position: x.position, is_head: !!x.is_head, head_title: (x.head_title || 'jefe') as HeadTitle })),
  );
  const setPlace = (i: number, v: Partial<Place>) => setPlaces((list) => list.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const [busy, setBusy] = useState(false);
  const options = useMemo(() => areaOptions(data.areas), [data.areas]);
  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  const usedAreas = new Set([f.area_id, ...places.map((x) => x.area_id)]);
  const freeArea = options.find((o) => !usedAreas.has(o.area.id))?.area.id;

  // Para "Reporta a": primero las personas del área elegida, luego el resto agrupado por área
  const reportGroups = useMemo(() => {
    const others = data.people.filter((p) => p.id !== item?.id);
    const groups = new Map<number, Person[]>();
    for (const p of others) {
      if (!groups.has(p.area_id)) groups.set(p.area_id, []);
      groups.get(p.area_id)!.push(p);
    }
    const order = [f.area_id, ...options.map((o) => o.area.id).filter((id) => id !== f.area_id)];
    return order.filter((id) => groups.has(id)).map((id) => ({ area: areaById.get(id)!, people: groups.get(id)! }));
  }, [data.people, item, f.area_id, options, areaById]);

  const currentHead = data.people.find((p) => p.area_id === f.area_id && p.is_head && p.id !== item?.id);

  const submit = async (another: boolean) => {
    if (places.some((x) => !x.area_id)) return toast('Elige el área en “También está en”', 'error');
    setBusy(true);
    const body = { ...f, placements: places };
    try {
      if (item) await api(`/people/${item.id}`, { method: 'PUT', body });
      else await api('/people', { method: 'POST', body });
      const msg = item ? 'Datos actualizados' : `${f.name} agregado(a)`;
      if (another) onAddAnother(msg, f.area_id, 'new');
      else onDone(msg);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!item) return;
    const ok = await confirm({
      title: `¿Eliminar a ${item.name}?`,
      message: `Se quitará del organigrama${places.length ? ', también de las otras áreas donde está' : ''}. Quienes le reportaban quedarán bajo el jefe de su área.`,
      confirmText: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/people/${item.id}`, { method: 'DELETE' });
      onDone('Persona eliminada');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const areaColor = areaById.get(f.area_id)?.color ?? '#64748b';

  if (!data.areas.length) {
    return (
      <div className="editor-card">
        <p>Primero crea al menos un área para poder agregar personas.</p>
      </div>
    );
  }

  const MODES: { value: PersonMode; label: string }[] = [
    { value: 'new', label: 'Una persona' },
    { value: 'many', label: 'Varias a la vez' },
    { value: 'existing', label: 'Ya están registradas' },
  ];
  const modeSwitch = !item && (
    <div className="seg person-mode" role="radiogroup" aria-label="Cómo agregar personas">
      {MODES.filter((m) => m.value !== 'existing' || data.people.length > 0).map((m) => (
        <button key={m.value} type="button" role="radio" aria-checked={mode === m.value} className={mode === m.value ? 'on' : ''} onClick={() => setMode(m.value)}>
          {m.label}
        </button>
      ))}
    </div>
  );

  if (!item && mode !== 'new') {
    const shared = { data, area: f.area_id, setArea: (id: number) => setF({ ...f, area_id: id, reports_to: null }), onAddAnother, onCancel };
    return (
      <div className={`editor-card ${mode === 'many' ? 'wide' : ''}`}>
        <div className="editor-title">
          <span className="editor-icon" style={{ background: areaColor }}>
            <UserPlus size={20} />
          </span>
          <div>
            <h2>{mode === 'many' ? 'Agregar varias personas' : 'Agregar a otra área'}</h2>
            <p>{mode === 'many' ? 'Escríbelas todas y guárdalas de una sola vez.' : 'Personas que ya están en el organigrama y también trabajan en otra área.'}</p>
          </div>
        </div>
        {modeSwitch}
        {mode === 'many' ? <ManyPeopleForm {...shared} rows={rows} setRows={setRows} /> : <ExistingPersonForm {...shared} />}
      </div>
    );
  }

  return (
    <form
      className="editor-card"
      onSubmit={(e) => {
        e.preventDefault();
        submit(!item); // al agregar, el formulario queda abierto para la siguiente
      }}
    >
      <div className="editor-title">
        <span className="editor-icon" style={{ background: areaColor }}>
          <UserRound size={20} />
        </span>
        <div>
          <h2>{item ? 'Editar persona' : 'Nueva persona'}</h2>
          <p>{item ? item.name : 'Un colaborador con su cargo y datos de contacto.'}</p>
        </div>
      </div>
      {modeSwitch}

      <div className="grid-2">
        <label className="field">
          <span>Nombre completo *</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ej. María Torres Rojas" autoFocus required />
        </label>
        <label className="field">
          <span>Cargo *</span>
          <input value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} placeholder="Ej. Analista contable" required />
        </label>
      </div>

      <div className="grid-2">
        <label className="field">
          <span>{places.length ? 'Área principal *' : '¿En qué área va? *'}</span>
          <select value={f.area_id} onChange={(e) => {
              const id = Number(e.target.value);
              setF({ ...f, area_id: id, reports_to: null });
              setPlaces((list) => list.filter((x) => x.area_id !== id));
            }}>
            {options.map(({ area, depth }) => (
              <option key={area.id} value={area.id}>
                {indent(depth) + area.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Reporta a</span>
          <select value={f.reports_to ?? ''} onChange={(e) => setF({ ...f, reports_to: e.target.value ? Number(e.target.value) : null })}>
            <option value="">— Automático (jefe del área) —</option>
            {reportGroups.map((g) => (
              <optgroup key={g.area.id} label={g.area.name}>
                {g.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.position}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <small className="hint">Si lo dejas en automático, se ubicará debajo del jefe del área.</small>
        </label>
      </div>

      <div className={`head-box ${f.is_head ? 'on' : ''}`}>
        <label className="check">
          <input type="checkbox" checked={f.is_head} onChange={(e) => setF({ ...f, is_head: e.target.checked })} />
          <span>
            <strong>Es responsable de esta área</strong>
            <small>
              Aparece arriba en el área y su nombre se muestra en el mapa.
              {f.is_head && currentHead ? ` Ya figura como responsable: ${currentHead.name} (${headLabel(currentHead)}).` : ''}
            </small>
          </span>
        </label>
        {f.is_head && (
          <div className="head-titles">
            <span>¿Qué tipo de responsable es?</span>
            <div className="seg" role="radiogroup" aria-label="Tipo de responsable">
              {HEAD_TITLES.map((h) => (
                <button
                  key={h.value}
                  type="button"
                  role="radio"
                  aria-checked={f.head_title === h.value}
                  className={f.head_title === h.value ? 'on' : ''}
                  onClick={() => setF({ ...f, head_title: h.value })}
                >
                  {h.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="places">
        <span className="field-label">También está en</span>
        {places.map((x, i) => (
          <div className="place-row" key={i}>
            <select aria-label="Otra área" value={x.area_id} onChange={(e) => setPlace(i, { area_id: Number(e.target.value) })}>
              {options
                .filter((o) => o.area.id === x.area_id || !usedAreas.has(o.area.id))
                .map(({ area, depth }) => (
                  <option key={area.id} value={area.id}>
                    {indent(depth) + area.name}
                  </option>
                ))}
              {!x.area_id && <option value={0}>— Elige el área —</option>}
            </select>
            <input aria-label="Cargo en esa área" value={x.position} onChange={(e) => setPlace(i, { position: e.target.value })} placeholder={f.position || 'Cargo en esa área'} />
            <HeadSelect value={x} onChange={(v) => setPlace(i, v)} />
            <button type="button" className="icon-btn" onClick={() => setPlaces(places.filter((_, j) => j !== i))} aria-label="Quitar de esa área" title="Quitar de esa área">
              <X size={17} />
            </button>
          </div>
        ))}
        {freeArea != null && (
          <button type="button" className="btn ghost" onClick={() => setPlaces([...places, { area_id: 0, position: '', is_head: false, head_title: 'jefe' }])}>
            <Plus size={16} /> Agregar a otra área
          </button>
        )}
      </div>

      <div className="grid-2">
        <label className="field">
          <span>Teléfono / celular</span>
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="Ej. 987 654 321" inputMode="tel" />
        </label>
        <label className="field">
          <span>Correo</span>
          <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nombre@empresa.com" />
        </label>
      </div>

      <label className="field narrow">
        <span>Orden</span>
        <input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} />
      </label>

      <div className="editor-actions">
        {item && (
          <button type="button" className="btn danger-ghost" onClick={remove}>
            <Trash2 size={17} /> Eliminar
          </button>
        )}
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onCancel}>
          <X size={17} /> {item ? 'Cancelar' : 'Cerrar'}
        </button>
        {!item && (
          <button type="button" className="btn soft" disabled={busy} onClick={(e) => (e.currentTarget.form?.reportValidity() ? submit(false) : null)}>
            Guardar y cerrar
          </button>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? <Loader2 className="spin" size={17} /> : item ? <Save size={17} /> : <UserPlus size={17} />} {item ? 'Guardar cambios' : 'Guardar y agregar otra'}
        </button>
      </div>
    </form>
  );
}
