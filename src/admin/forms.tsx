import { useMemo, useState, type FormEvent } from 'react';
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
function HeadSelect({ value, onChange }: { value: Pick<Place, 'is_head' | 'head_title'>; onChange: (v: Pick<Place, 'is_head' | 'head_title'>) => void }) {
  return (
    <select
      aria-label="¿Es responsable de esa área?"
      value={value.is_head ? value.head_title : ''}
      onChange={(e) => onChange({ is_head: !!e.target.value, head_title: (e.target.value || 'jefe') as HeadTitle })}
    >
      <option value="">No es responsable</option>
      {HEAD_TITLES.map((h) => (
        <option key={h.value} value={h.value}>
          {h.label}
        </option>
      ))}
    </select>
  );
}

/** Agrega a un área a alguien que ya está registrado en otra, sin duplicar sus datos. */
function ExistingPersonForm({
  data,
  areaId,
  onDone,
  onAddAnother,
  onCancel,
}: {
  data: OrgData;
  areaId: number;
  onDone: (msg: string) => void;
  onAddAnother: (msg: string, areaId: number) => void;
  onCancel: () => void;
}) {
  const { toast } = useUi();
  const [area, setArea] = useState(areaId);
  const [q, setQ] = useState('');
  const [person, setPerson] = useState<Person | null>(null);
  const [f, setF] = useState({ position: '', is_head: false, head_title: 'jefe' as HeadTitle });
  const [busy, setBusy] = useState(false);
  const options = useMemo(() => areaOptions(data.areas), [data.areas]);
  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  const already = useMemo(
    () => new Set([...data.people.filter((p) => p.area_id === area).map((p) => p.id), ...(data.placements ?? []).filter((x) => x.area_id === area).map((x) => x.person_id)]),
    [data, area],
  );
  const matches = useMemo(() => {
    const words = norm(q.trim()).split(/\s+/);
    return data.people
      .filter((p) => {
        const s = norm(`${p.name} ${p.position} ${p.email} ${areaById.get(p.area_id)?.name ?? ''}`);
        return words.every((w) => s.includes(w));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [q, data.people, areaById]);

  const submit = async (another: boolean) => {
    if (!person || already.has(person.id)) return;
    setBusy(true);
    try {
      await api(`/people/${person.id}/areas`, { method: 'POST', body: { area_id: area, ...f } });
      const msg = `${person.name} ahora también está en ${areaById.get(area)?.name}`;
      if (another) onAddAnother(msg, area);
      else onDone(msg);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <label className="field">
        <span>¿A qué área la agregas? *</span>
        <select value={area} onChange={(e) => setArea(Number(e.target.value))}>
          {options.map(({ area: a, depth }) => (
            <option key={a.id} value={a.id}>
              {indent(depth) + a.name}
            </option>
          ))}
        </select>
      </label>

      {person ? (
        <>
          <div className="picked">
            <Avatar name={person.name} color={areaById.get(person.area_id)?.color ?? '#64748b'} size={38} />
            <span className="pick-text">
              <strong>{person.name}</strong>
              <small>
                {person.position} · {areaById.get(person.area_id)?.name}
              </small>
            </span>
            <button type="button" className="btn ghost" onClick={() => setPerson(null)}>
              Cambiar
            </button>
          </div>
          {already.has(person.id) && <p className="pick-warn">Esta persona ya está en el área elegida.</p>}
          <div className="grid-2">
            <label className="field">
              <span>Cargo en esta área</span>
              <input value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} placeholder={person.position} autoFocus />
              <small className="hint">Si lo dejas vacío, se muestra su cargo principal.</small>
            </label>
            <label className="field">
              <span>¿Es responsable de esta área?</span>
              <HeadSelect value={f} onChange={(v) => setF({ ...f, ...v })} />
            </label>
          </div>
        </>
      ) : (
        <>
          <label className="field pick-search">
            <span>Busca a la persona *</span>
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
              <button key={p.id} type="button" className="mini-person" disabled={already.has(p.id)} onClick={() => setPerson(p)}>
                <Avatar name={p.name} color={areaById.get(p.area_id)?.color ?? '#64748b'} size={30} />
                <span>
                  <strong>{p.name}</strong>
                  <small>{already.has(p.id) ? 'Ya está en esta área' : `${p.position} · ${areaById.get(p.area_id)?.name ?? ''}`}</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="editor-actions">
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={onCancel}>
          <X size={17} /> Cancelar
        </button>
        <button type="button" className="btn soft" disabled={busy || !person || already.has(person.id)} onClick={() => submit(true)}>
          <UserPlus size={17} /> Guardar y agregar otra
        </button>
        <button className="btn primary" disabled={busy || !person || already.has(person.id)}>
          {busy ? <Loader2 className="spin" size={17} /> : <Save size={17} />} Agregar al área
        </button>
      </div>
    </form>
  );
}

export function PersonForm({
  data,
  item,
  areaId,
  onDone,
  onAddAnother,
  onCancel,
}: {
  data: OrgData;
  item?: Person;
  areaId?: number;
  onDone: (msg: string) => void;
  onAddAnother: (msg: string, areaId: number) => void;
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
  const [existing, setExisting] = useState(false);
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
      if (another) onAddAnother(msg, f.area_id);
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

  const modeSwitch = !item && data.people.length > 0 && (
    <div className="seg person-mode" role="radiogroup" aria-label="Qué persona agregar">
      <button type="button" role="radio" aria-checked={!existing} className={existing ? '' : 'on'} onClick={() => setExisting(false)}>
        Persona nueva
      </button>
      <button type="button" role="radio" aria-checked={existing} className={existing ? 'on' : ''} onClick={() => setExisting(true)}>
        Ya está registrada
      </button>
    </div>
  );

  if (existing) {
    return (
      <div className="editor-card">
        <div className="editor-title">
          <span className="editor-icon" style={{ background: areaColor }}>
            <UserPlus size={20} />
          </span>
          <div>
            <h2>Agregar a otra área</h2>
            <p>Alguien que ya está en el organigrama y también trabaja en otra área.</p>
          </div>
        </div>
        {modeSwitch}
        <ExistingPersonForm data={data} areaId={f.area_id} onDone={onDone} onAddAnother={onAddAnother} onCancel={onCancel} />
      </div>
    );
  }

  return (
    <form
      className="editor-card"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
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
          <X size={17} /> Cancelar
        </button>
        {!item && (
          <button type="button" className="btn soft" disabled={busy} onClick={(e) => (e.currentTarget.form?.reportValidity() ? submit(true) : null)}>
            <UserPlus size={17} /> Guardar y agregar otra
          </button>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? <Loader2 className="spin" size={17} /> : <Save size={17} />} {item ? 'Guardar cambios' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
