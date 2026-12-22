import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2, ChevronDown, Contact, FileSpreadsheet, ChevronRight, FolderPlus, FolderTree, KeyRound, Layers, LogOut, Map as MapIcon,
  Eraser, Eye, EyeOff, FlaskConical, Laptop, Loader2, Moon, Trash2, Network, Palette, Plus, RotateCcw, Search, Settings2, Sun, UserPlus, UserRound, Users,
} from 'lucide-react';
import { headLabel, type Area, type DemoStatus, type OrgData, type Person, type User } from '../types';
import { api } from '../api';
import { indexOrg } from '../org';
import { norm } from '../utils';
import Avatar from '../components/Avatar';
import { useUi } from '../components/ui';
import { AreaForm, PersonForm, type PersonMode } from './forms';
import UsersAdmin from './UsersAdmin';
import ThemeToggle from '../components/ThemeToggle';
import BrandLogo from '../components/BrandLogo';
import { useTheme, type ThemePref } from '../theme';
import ImportExport from './ImportExport';
import LogoUploader from './LogoUploader';
import PeopleAdmin from './PeopleAdmin';

type Editor =
  | { kind: 'choose'; areaId?: number }
  | { kind: 'area'; item?: Area; parentId?: number | null; n: number }
  | { kind: 'person'; item?: Person; areaId?: number; mode?: PersonMode; n: number }
  | null;

let formSeq = 0;

export default function AdminPanel({
  data,
  user,
  reload,
  onExit,
  onLogout,
}: {
  data: OrgData;
  user: User;
  reload: () => Promise<void>;
  onExit: () => void;
  onLogout: () => void;
}) {
  const { toast, confirm } = useUi();
  const [tab, setTab] = useState<'estructura' | 'personas' | 'excel' | 'usuarios' | 'ajustes'>('estructura');
  const [editor, setEditor] = useState<Editor>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [q, setQ] = useState('');
  const idx = useMemo(() => indexOrg(data), [data]);

  const edit = (e: Editor) => setEditor(e && e.kind !== 'choose' ? { ...e, n: ++formSeq } : e);
  const done = async (msg: string) => {
    toast(msg);
    setEditor(null);
    await reload();
  };

  // Áreas en 0 que todavía no se han definido como cuadros sin personas
  const undefinedEmpty = useMemo(() => data.areas.filter((a) => !a.no_people && !idx.peopleByArea.get(a.id)?.length), [data.areas, idx]);
  const markEmpty = async () => {
    const n = undefinedEmpty.length;
    const ok = await confirm({
      title: n === 1 ? '¿Marcar 1 área como cuadro sin personas?' : `¿Marcar ${n} áreas como cuadros sin personas?`,
      message:
        'En el organigrama ya no les saldrá «0 personas». Si luego agregas a alguien en una de ellas, vuelve sola a mostrar sus personas. También puedes cambiarlo al editar cada área.',
      confirmText: 'Marcar',
    });
    if (!ok) return;
    try {
      const r = await api<{ marked: number }>('/areas/no-people', { method: 'POST', body: { ids: undefinedEmpty.map((a) => a.id) } });
      await done(r.marked === 1 ? '1 área marcada sin personas' : `${r.marked} áreas marcadas sin personas`);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const roots = useMemo(
    () => data.areas.filter((a) => a.parent_id == null || !idx.areaById.has(a.parent_id)).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [data.areas, idx],
  );

  // Búsqueda: qué áreas y personas mostrar
  const visible = useMemo(() => {
    const n = norm(q.trim());
    if (!n) return null;
    const areas = new Set<number>();
    const people = new Set<number>();
    const addWithAncestors = (id: number) => {
      areas.add(id);
      idx.ancestors(id).forEach((a) => areas.add(a.id));
    };
    data.areas.forEach((a) => norm(a.name).includes(n) && addWithAncestors(a.id));
    idx.appearances.forEach((p) => {
      if (norm(`${p.name} ${p.position} ${p.email}`).includes(n)) {
        people.add(p.id);
        addWithAncestors(p.area_id);
      }
    });
    return { areas, people };
  }, [q, data, idx]);

  const toggle = (id: number) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectedKey = editor && editor.kind !== 'choose' && editor.item ? `${editor.kind}-${editor.item.id}` : '';

  const renderArea = (a: Area, depth: number) => {
    if (visible && !visible.areas.has(a.id)) return null;
    const people = (idx.peopleByArea.get(a.id) ?? []).filter((p) => !visible || visible.people.has(p.id) || norm(a.name).includes(norm(q.trim())));
    const subs = (idx.childAreas.get(a.id) ?? []).slice().sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name));
    const open = visible ? true : !collapsed.has(a.id);
    return (
      <div key={a.id} className="tr-group">
        <div className={`tr-row area ${selectedKey === `area-${a.id}` ? 'sel' : ''}`} style={{ paddingLeft: 8 + depth * 18 }}>
          <button className="tr-toggle" onClick={() => toggle(a.id)} aria-label={open ? 'Contraer' : 'Expandir'}>
            {people.length + subs.length > 0 ? open ? <ChevronDown size={16} /> : <ChevronRight size={16} /> : null}
          </button>
          <span className="dot" style={{ background: a.color }} />
          <button className="tr-label" onClick={() => edit({ kind: 'area', item: a, n: 0 })}>
            {a.name}
          </button>
          {idx.showsPeople(a, idx.total(a.id)) ? (
            <span className="tr-count">{idx.total(a.id)}</span>
          ) : (
            <span className="tr-count none" title="Cuadro sin personas">—</span>
          )}
          <span className="tr-actions">
            <button className="icon-btn sm" title="Agregar subárea aquí" onClick={() => edit({ kind: 'area', parentId: a.id, n: 0 })}>
              <FolderPlus size={15} />
            </button>
            <button className="icon-btn sm" title="Agregar persona aquí" onClick={() => edit({ kind: 'person', areaId: a.id, n: 0 })}>
              <UserPlus size={15} />
            </button>
          </span>
        </div>
        {open && (
          <>
            {people.map((p) => (
              <button
                key={`p${p.id}`}
                className={`tr-row person ${selectedKey === `person-${p.id}` ? 'sel' : ''}`}
                style={{ paddingLeft: 8 + (depth + 1) * 18 + 22 }}
                onClick={() => edit({ kind: 'person', item: idx.personById.get(p.id), n: 0 })}
                title={p.extra ? `Su área principal es ${idx.areaById.get(idx.personById.get(p.id)!.area_id)?.name}` : undefined}
              >
                <Avatar name={p.name} color={a.color} size={24} />
                <span className="tr-person">
                  <strong>{p.name}</strong>
                  <small>{p.position}</small>
                </span>
                {p.extra ? <span className="tr-extra">también aquí</span> : null}
                {p.is_head ? <span className="badge">{headLabel(p)}</span> : null}
              </button>
            ))}
            {subs.map((s) => renderArea(s, depth + 1))}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="admin">
      <header className="topbar">
        <div className="brand">
          <BrandLogo url={data.settings.logo_url} />
          <span className="brand-text">
            <strong>{data.settings.company_name}</strong>
            <small>Panel de administración</small>
          </span>
        </div>
        <nav className="tabs" aria-label="Secciones">
          <button className={tab === 'estructura' ? 'on' : ''} onClick={() => setTab('estructura')}>
            <FolderTree size={16} /> Estructura
          </button>
          <button className={tab === 'personas' ? 'on' : ''} onClick={() => setTab('personas')}>
            <Contact size={16} /> Personas
          </button>
          <button className={tab === 'excel' ? 'on' : ''} onClick={() => setTab('excel')}>
            <FileSpreadsheet size={16} /> Excel
          </button>
          <button className={tab === 'usuarios' ? 'on' : ''} onClick={() => setTab('usuarios')}>
            <Users size={16} /> Usuarios
          </button>
          <button className={tab === 'ajustes' ? 'on' : ''} onClick={() => setTab('ajustes')}>
            <Settings2 size={16} /> Ajustes
          </button>
        </nav>
        <div className="top-actions">
          <ThemeToggle />
          <button className="btn primary" onClick={onExit}>
            <MapIcon size={17} /> <span className="hide-sm">Ver organigrama</span>
          </button>
          <button className="icon-btn" onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión">
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {tab === 'estructura' && (
        <div className="admin-grid">
          <aside className="tree-pane">
            <div className="tree-head">
              <div className="tree-search">
                <Search size={16} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la estructura…" />
              </div>
              <button className="btn primary" onClick={() => setEditor({ kind: 'choose' })}>
                <Plus size={17} /> Agregar
              </button>
            </div>
            <div className="tree-tools">
              <span>
                {data.areas.length} áreas · {data.people.length} personas
              </span>
              <span>
                <button className="link" onClick={() => setCollapsed(new Set())}>Expandir todo</button> ·{' '}
                <button className="link" onClick={() => setCollapsed(new Set(data.areas.map((a) => a.id)))}>Contraer todo</button>
              </span>
            </div>
            {undefinedEmpty.length > 0 && (
              <div className="tree-tools">
                <span>{undefinedEmpty.length === 1 ? '1 área está en 0 personas' : `${undefinedEmpty.length} áreas están en 0 personas`}</span>
                <button className="link" onClick={markEmpty}>Marcar sin personas</button>
              </div>
            )}
            <div className="tree">
              {roots.map((a) => renderArea(a, 0))}
              {!data.areas.length && <p className="muted pad">Aún no hay áreas. Usa “Agregar” para crear la primera.</p>}
              {visible && visible.areas.size === 0 && <p className="muted pad">Sin coincidencias.</p>}
            </div>
          </aside>

          <section className="editor-pane">
            <AnimatePresence mode="wait">
              <motion.div
                key={editor ? (editor.kind === 'choose' ? 'choose' : `${editor.kind}-${editor.n}`) : 'welcome'}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
              >
                {!editor && <Welcome data={data} onAdd={() => setEditor({ kind: 'choose' })} />}
                {editor?.kind === 'choose' && (
                  <div className="editor-card">
                    <h2 className="center">¿Qué deseas agregar?</h2>
                    <p className="muted center">Elige el tipo de elemento y luego indica dónde va en el organigrama.</p>
                    <div className="choose-grid">
                      <button className="choose" onClick={() => edit({ kind: 'area', n: 0 })}>
                        <span className="choose-icon area">
                          <Layers size={28} />
                        </span>
                        <strong>Área nueva</strong>
                        <small>Gerencia, departamento o equipo. Se muestra como un grupo de color en el mapa.</small>
                      </button>
                      <button className="choose" onClick={() => edit({ kind: 'person', n: 0 })} disabled={!data.areas.length}>
                        <span className="choose-icon person">
                          <UserRound size={28} />
                        </span>
                        <strong>Persona</strong>
                        <small>{data.areas.length ? 'Colaborador con su cargo, teléfono y correo.' : 'Primero crea un área.'}</small>
                      </button>
                    </div>
                  </div>
                )}
                {editor?.kind === 'area' && (
                  <AreaForm data={data} item={editor.item} parentId={editor.parentId} onDone={done} onCancel={() => setEditor(null)} />
                )}
                {editor?.kind === 'person' && (
                  <PersonForm
                    data={data}
                    item={editor.item}
                    areaId={editor.areaId}
                    onDone={done}
                    mode={editor.mode}
                    onAddAnother={async (msg, areaId, mode) => {
                      toast(msg);
                      await reload();
                      edit({ kind: 'person', areaId, mode, n: 0 });
                    }}
                    onCancel={() => setEditor(null)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </section>
        </div>
      )}

      {tab === 'personas' && (
        <PeopleAdmin
          data={data}
          reload={reload}
          onEdit={(item) => {
            setTab('estructura');
            edit({ kind: 'person', item, n: 0 });
          }}
          onAdd={() => {
            setTab('estructura');
            edit(data.areas.length ? { kind: 'person', n: 0 } : { kind: 'choose' });
          }}
        />
      )}
      {tab === 'excel' && <ImportExport data={data} reload={reload} />}
      {tab === 'usuarios' && <UsersAdmin me={user} />}
      {tab === 'ajustes' && <SettingsAdmin data={data} reload={reload} />}
    </div>
  );
}

function Welcome({ data, onAdd }: { data: OrgData; onAdd: () => void }) {
  const heads = data.people.filter((p) => p.is_head).length;
  return (
    <div className="editor-card welcome">
      <div className="stats-row">
        <div className="stat">
          <Layers size={20} />
          <strong>{data.areas.length}</strong>
          <span>Áreas</span>
        </div>
        <div className="stat">
          <Users size={20} />
          <strong>{data.people.length}</strong>
          <span>Personas</span>
        </div>
        <div className="stat">
          <UserRound size={20} />
          <strong>{heads}</strong>
          <span>Jefaturas</span>
        </div>
      </div>
      <h2>Arma el organigrama paso a paso</h2>
      <ol className="steps">
        <li>
          Pulsa <strong>Agregar</strong> y elige <em>Área nueva</em>. Indica de qué área depende y su color.
        </li>
        <li>
          Agrega <em>Personas</em> a cada área con su cargo, teléfono y correo. Marca quién es el responsable (jefe, gerente, director o presidente).
        </li>
        <li>
          ¿Son muchas personas? En la pestaña <strong>Excel</strong> descarga la plantilla, llénala y súbela.
        </li>
        <li>
          En el árbol de la izquierda usa <FolderPlus size={14} /> o <UserPlus size={14} /> para agregar directamente dentro de un área. Haz clic en cualquier elemento para editarlo.
        </li>
      </ol>
      <button className="btn primary" onClick={onAdd}>
        <Plus size={17} /> Agregar ahora
      </button>
    </div>
  );
}

function SettingsAdmin({ data, reload }: { data: OrgData; reload: () => Promise<void> }) {
  const { toast } = useUi();
  const [company, setCompany] = useState(data.settings.company_name);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });

  const saveCompany = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/settings', { method: 'PUT', body: { company_name: company } });
      toast('Nombre de la empresa actualizado');
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const savePw = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.next !== pw.confirm) return toast('Las contraseñas nuevas no coinciden', 'error');
    try {
      await api('/auth/password', { method: 'POST', body: { current: pw.current, next: pw.next } });
      toast('Contraseña actualizada');
      setPw({ current: '', next: '', confirm: '' });
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="admin-page">
      <div className="admin-columns">
        <Appearance />
        <form className="panel-card" onSubmit={saveCompany}>
          <h2>
            <Building2 size={20} /> Empresa
          </h2>
          <label className="field">
            <span>Nombre que se muestra en el organigrama</span>
            <input value={company} onChange={(e) => setCompany(e.target.value)} required />
          </label>
          <button className="btn primary">Guardar nombre</button>
          <LogoUploader logo={data.settings.logo_url} reload={reload} />
        </form>
        <form className="panel-card" onSubmit={savePw}>
          <h2>
            <KeyRound size={20} /> Mi contraseña
          </h2>
          <label className="field">
            <span>Contraseña actual</span>
            <input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" />
          </label>
          <label className="field">
            <span>Nueva contraseña</span>
            <input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required minLength={8} autoComplete="new-password" />
          </label>
          <label className="field">
            <span>Repite la nueva contraseña</span>
            <input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required minLength={8} autoComplete="new-password" />
          </label>
          <button className="btn primary">Cambiar contraseña</button>
        </form>
        <DemoData data={data} reload={reload} />
        <DataCleanup data={data} reload={reload} />
      </div>
    </div>
  );
}

function Appearance() {
  const { pref, setPref } = useTheme();
  const options: { value: ThemePref; label: string; icon: React.ReactNode }[] = [
    { value: 'light', label: 'Claro', icon: <Sun size={15} /> },
    { value: 'dark', label: 'Oscuro', icon: <Moon size={15} /> },
    { value: 'system', label: 'Sistema', icon: <Laptop size={15} /> },
  ];
  return (
    <section className="panel-card appearance-card">
      <h2>
        <Palette size={20} /> Apariencia
      </h2>
      <p className="muted">Elige cómo se ve el organigrama en este navegador. “Sistema” sigue la configuración de Windows.</p>
      <div className="theme-options" role="radiogroup" aria-label="Tema">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={pref === o.value}
            className={`theme-option ${pref === o.value ? 'on' : ''}`}
            onClick={() => setPref(o.value)}
          >
            <span className={`theme-preview ${o.value}`} aria-hidden="true" />
            <span>
              {o.icon} {o.label}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function DemoData({ data, reload }: { data: OrgData; reload: () => Promise<void> }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState<'' | 'toggle' | 'load' | 'delete'>('');
  const demo = data.demo ?? { areas: 0, people: 0, hidden: false };
  const loaded = demo.areas + demo.people > 0;
  const size = `${plural(demo.areas, 'área', 'áreas')} y ${plural(demo.people, 'persona', 'personas')}`;

  const run = async (kind: 'toggle' | 'load' | 'delete', task: () => Promise<string>) => {
    setBusy(kind);
    try {
      const msg = await task();
      await reload();
      toast(msg);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const toggle = () =>
    run('toggle', async () => {
      await api('/demo', { method: 'POST', body: { action: demo.hidden ? 'show' : 'hide' } });
      return demo.hidden ? 'Los datos de ejemplo se ven de nuevo' : 'Datos de ejemplo ocultos';
    });

  const load = async () => {
    if (loaded) {
      const ok = await confirm({
        title: '¿Restaurar los datos de ejemplo?',
        message: 'La empresa de ejemplo vuelve a su estado original y se pierden los cambios que le hayas hecho. Tus áreas y personas no se tocan.',
        confirmText: 'Restaurar ejemplo',
      });
      if (!ok) return;
    }
    run('load', async () => {
      const r = await api<DemoStatus>('/demo', { method: 'POST', body: { action: 'load' } });
      return `Ejemplo cargado: ${r.areas} áreas y ${r.people} personas`;
    });
  };

  const remove = async () => {
    const ok = await confirm({
      title: '¿Borrar los datos de ejemplo?',
      message: `Se borrarán ${size} de ejemplo. Lo que hayas agregado tú se conserva. Si solo quieres que no se vean, usa «Ocultar».`,
      confirmText: 'Borrar ejemplo',
      danger: true,
    });
    if (!ok) return;
    run('delete', async () => {
      const r = await api<{ areasDeleted: number; peopleDeleted: number; areasKept: number }>('/org/clear', { method: 'POST', body: { scope: 'demo' } });
      return (
        `Se borraron ${plural(r.areasDeleted, 'área', 'áreas')} y ${plural(r.peopleDeleted, 'persona', 'personas')} de ejemplo` +
        (r.areasKept ? ` (se conservaron ${plural(r.areasKept, 'área', 'áreas')} con datos tuyos)` : '')
      );
    });
  };

  const icon = (kind: typeof busy, el: ReactNode) => (busy === kind ? <Loader2 className="spin" size={20} /> : el);

  return (
    <section className="panel-card demo-card">
      <h2>
        <FlaskConical size={20} /> Datos de ejemplo
        {loaded && <span className={`demo-state ${demo.hidden ? 'off' : ''}`}>{demo.hidden ? 'Ocultos' : 'Visibles'}</span>}
      </h2>
      <p className="muted">
        {!loaded
          ? 'Carga una empresa ficticia completa para ver cómo funciona el organigrama. No cambia tus datos.'
          : demo.hidden
            ? `Hay ${size} de ejemplo guardadas, pero nadie las ve. Puedes mostrarlas cuando quieras.`
            : `Se ven ${size} de ejemplo. Al ocultarlas no se borran: solo dejan de verse para todos los usuarios.`}
      </p>
      <div className="demo-actions">
        {loaded ? (
          <>
            <button className="btn primary big" onClick={toggle} disabled={busy !== ''}>
              {icon('toggle', demo.hidden ? <Eye size={20} /> : <EyeOff size={20} />)}
              {demo.hidden ? 'Mostrar datos de ejemplo' : 'Ocultar datos de ejemplo'}
            </button>
            <button className="btn soft big" onClick={load} disabled={busy !== ''}>
              {icon('load', <RotateCcw size={20} />)} Restaurar ejemplo
            </button>
            <button className="btn danger-ghost big" onClick={remove} disabled={busy !== ''}>
              {icon('delete', <Trash2 size={20} />)} Borrar ejemplo
            </button>
          </>
        ) : (
          <button className="btn primary big" onClick={load} disabled={busy !== ''}>
            {icon('load', <Plus size={20} />)} Cargar datos de ejemplo
          </button>
        )}
      </div>
    </section>
  );
}

function DataCleanup({ data, reload }: { data: OrgData; reload: () => Promise<void> }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const hiddenDemo = !!data.demo?.hidden && data.demo.areas + data.demo.people > 0;

  const clearAll = async () => {
    const ok = await confirm({
      title: '¿Vaciar todo el organigrama?',
      message: `Se eliminarán todas las áreas y personas, incluidas las que agregaste tú${hiddenDemo ? ' y los datos de ejemplo ocultos' : ''}. Los usuarios y ajustes se mantienen. No se puede deshacer: te recomendamos exportar una copia en la pestaña Excel antes.`,
      confirmText: 'Vaciar todo',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ areasDeleted: number; peopleDeleted: number }>('/org/clear', { method: 'POST', body: { scope: 'all' } });
      await reload();
      toast(`Se eliminaron ${plural(r.areasDeleted, 'área', 'áreas')} y ${plural(r.peopleDeleted, 'persona', 'personas')}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel-card danger-card">
      <h2>
        <Eraser size={20} /> Limpiar organigrama
      </h2>
      <div className="cleanup-row">
        <div>
          <strong>Vaciar todo</strong>
          <p className="muted">Borra todas las áreas y personas para empezar desde cero. Los usuarios no se eliminan.</p>
        </div>
        <button className="btn danger" onClick={clearAll} disabled={(!data.areas.length && !hiddenDemo) || busy}>
          {busy ? <Loader2 className="spin" size={17} /> : <Trash2 size={17} />} Vaciar todo
        </button>
      </div>
    </section>
  );
}
