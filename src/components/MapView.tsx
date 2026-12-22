import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutGrid, Layers, LocateFixed, LogOut, Minus, Network, Plus, Settings, Users } from 'lucide-react';
import { headLabel, type Area, type OrgData, type Person, type Rect, type User } from '../types';
import { indexOrg } from '../org';
import { LABEL_H, layoutAreas, NH, NW, type Region } from '../layout';
import { clamp, readableText } from '../utils';
import SearchBox from './SearchBox';
import AreaDetail from './AreaDetail';
import PersonCard from './PersonCard';
import ThemeToggle from './ThemeToggle';
import BrandLogo from './BrandLogo';

type Cam = { x: number; y: number; k: number };
const MIN_K = 0.18; // si el organigrama no cabe con este zoom, se permite alejar hasta que quepa
const MAX_K = 2.2;
const FAR_K = 0.5; // por debajo de este zoom, las áreas se ven como bloques grandes con su nombre
const OVERVIEW_K = 0.3; // por debajo de este zoom, cada área grande se engloba en un solo bloque de color
const GROUP_KEY = 'organigrama-bloques'; // preferencia de este navegador: 'no' = ver siempre el mapa completo
const TOP_GAP = 76; // espacio de la barra superior

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export default function MapView({
  data,
  user,
  onAdmin,
  onLogout,
}: {
  data: OrgData;
  user: User;
  onAdmin: () => void;
  onLogout: () => void;
}) {
  const idx = useMemo(() => indexOrg(data), [data]);
  const layout = useMemo(() => layoutAreas(data.areas), [data.areas]);

  const vpRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const cam = useRef<Cam>({ x: 0, y: 0, k: 1 });
  const anim = useRef(0);
  const drag = useRef({ down: false, moved: false, sx: 0, sy: 0, cx: 0, cy: 0, id: -1 });
  const [far, setFar] = useState(false);
  const [overview, setOverview] = useState(false);
  const [grouped, setGrouped] = useState(() => localStorage.getItem(GROUP_KEY) !== 'no');
  const [zoomPct, setZoomPct] = useState(100);
  const [grabbing, setGrabbing] = useState(false);
  const [lost, setLost] = useState(false); // el organigrama quedó fuera de vista o muy lejos
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [detail, setDetail] = useState<{ areaId: number; rect: Rect | null } | null>(null);
  const [exitRect, setExitRect] = useState<Rect | null>(null);
  const [person, setPerson] = useState<Person | null>(null);

  /* ---------------------------------------------------------- cámara */

  const apply = useCallback(() => {
    const { x, y, k } = cam.current;
    if (worldRef.current) worldRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${k})`;
    // La letra de los bloques nunca baja de cierto tamaño en pantalla (ver .region)
    if (k < OVERVIEW_K) worldRef.current?.style.setProperty('--k', String(k));
    setFar(k < FAR_K);
    setOverview(k < OVERVIEW_K);
    setZoomPct(Math.round(k * 100));

    // ¿Cuánto del organigrama se ve? Si casi nada, o quedó muy chico, se ofrece centrarlo.
    const vp = vpRef.current;
    const L = layoutRef.current;
    if (vp && L.width) {
      const vw = vp.clientWidth;
      const vh = vp.clientHeight - TOP_GAP;
      const cw = L.width * k;
      const ch = L.height * k;
      const ix = Math.max(0, Math.min(x + cw, vw) - Math.max(x, 0));
      const iy = Math.max(0, Math.min(y + ch, vh + TOP_GAP) - Math.max(y, TOP_GAP));
      const visible = (ix * iy) / Math.min(cw * ch, vw * vh);
      const tiny = cw < vw * 0.3 && ch < vh * 0.3;
      setLost(visible < 0.5 || tiny);
    }
  }, []);

  const stopAnim = () => cancelAnimationFrame(anim.current);

  /** Anima la cámara interpolando el punto central y el zoom (en escala logarítmica). */
  const animateTo = useCallback(
    (target: Cam, ms = 650) =>
      new Promise<void>((resolve) => {
        stopAnim();
        const vp = vpRef.current;
        if (!vp) return resolve();
        const vw = vp.clientWidth;
        const vh = vp.clientHeight;
        const from = { ...cam.current };
        const c0 = { x: (vw / 2 - from.x) / from.k, y: (vh / 2 - from.y) / from.k };
        const c1 = { x: (vw / 2 - target.x) / target.k, y: (vh / 2 - target.y) / target.k };
        const start = performance.now();
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const step = (now: number) => {
          const t = reduce ? 1 : Math.min(1, (now - start) / ms);
          const e = easeInOut(t);
          const k = Math.exp(Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * e);
          const cx = c0.x + (c1.x - c0.x) * e;
          const cy = c0.y + (c1.y - c0.y) * e;
          cam.current = { k, x: vw / 2 - cx * k, y: vh / 2 - cy * k };
          apply();
          if (t < 1) anim.current = requestAnimationFrame(step);
          else resolve();
        };
        anim.current = requestAnimationFrame(step);
      }),
    [apply],
  );

  const camFor = useCallback((r: Rect, k: number): Cam => {
    const vp = vpRef.current!;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    return { k, x: vw / 2 - (r.x + r.w / 2) * k, y: TOP_GAP / 2 + vh / 2 - (r.y + r.h / 2) * k };
  }, []);

  /** Zoom con el que se ve el organigrama completo. */
  const fitK = useCallback(() => {
    const vp = vpRef.current;
    const L = layoutRef.current;
    if (!vp || !L.width) return 1;
    return clamp(Math.min((vp.clientWidth - 80) / L.width, (vp.clientHeight - TOP_GAP - 80) / L.height), 0.06, 1);
  }, []);
  const minK = useCallback(() => Math.min(MIN_K, fitK()), [fitK]);

  const fitCam = useCallback((): Cam => {
    const vp = vpRef.current;
    if (!vp || !layout.width) return { x: 0, y: 0, k: 1 };
    const k = fitK();
    return camFor({ x: 0, y: 0, w: layout.width, h: layout.height }, k);
  }, [layout, camFor, fitK]);

  const fitted = useRef(false);
  useLayoutEffect(() => {
    if (fitted.current || !layout.width) return;
    fitted.current = true;
    cam.current = fitCam();
    apply();
  }, [layout, fitCam, apply]);

  /** Acerca la cámara a un área grande hasta que se lean sus cuadros. */
  const lockUntil = useRef(0); // mientras se acerca, la rueda no interrumpe
  const zoomToRegion = useCallback(
    (r: Region) => {
      const vp = vpRef.current!;
      const t = r.target;
      const k = Math.min((vp.clientWidth - 80) / t.w, (vp.clientHeight - TOP_GAP - 80) / t.h);
      lockUntil.current = performance.now() + 700;
      animateTo(camFor(t, clamp(k, OVERVIEW_K + 0.04, 0.9)), 650);
    },
    [animateTo, camFor],
  );
  /**
   * Los bloques de la vista de lejos no están en el mismo sitio que sus cuadros:
   * si el zoom sale de esa vista sobre un bloque, se lleva la cámara a su área.
   */
  const leaveOverview = useCallback(
    (nextK: number, x: number, y: number) => {
      if (cam.current.k >= OVERVIEW_K || nextK < OVERVIEW_K) return false;
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-region]');
      const r = el && layoutRef.current.regions[Number(el.dataset.region)];
      if (!r) return false;
      zoomToRegion(r);
      return true;
    },
    [zoomToRegion],
  );

  const zoomBy = (factor: number) => {
    const vp = vpRef.current!;
    const c = cam.current;
    const k = clamp(c.k * factor, minK(), MAX_K);
    const mx = vp.clientWidth / 2;
    const my = vp.clientHeight / 2;
    const box = vp.getBoundingClientRect();
    if (leaveOverview(k, box.left + mx, box.top + my)) return;
    animateTo({ k, x: mx - (mx - c.x) * (k / c.k), y: my - (my - c.y) * (k / c.k) }, 280);
  };

  const recenter = () => animateTo(fitCam(), 650);

  /** Cambia entre los bloques por área y el organigrama completo, y lo muestra entero. */
  const toggleGrouped = () => {
    localStorage.setItem(GROUP_KEY, grouped ? 'no' : 'si');
    setGrouped(!grouped);
    recenter();
  };

  // Tecla C: centrar el organigrama (si no se está escribiendo)
  const recenterRef = useRef(recenter);
  recenterRef.current = recenter;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'c' || e.key === 'C') recenterRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Al cambiar el tamaño de la ventana, recalcular si el organigrama sigue a la vista
  useEffect(() => {
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [apply]);

  // Zoom con la rueda del mouse, centrado en el cursor
  useEffect(() => {
    const vp = vpRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (performance.now() < lockUntil.current) return;
      stopAnim();
      const r = vp.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const c = cam.current;
      const k = clamp(c.k * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), minK(), MAX_K);
      if (leaveOverview(k, e.clientX, e.clientY)) return;
      cam.current = { k, x: mx - (mx - c.x) * (k / c.k), y: my - (my - c.y) * (k / c.k) };
      apply();
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [apply, minK, leaveOverview]);

  // Arrastrar para moverse
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    stopAnim();
    drag.current = { down: true, moved: false, sx: e.clientX, sy: e.clientY, cx: cam.current.x, cy: cam.current.y, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d.down) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      setGrabbing(true);
      vpRef.current?.setPointerCapture(d.id);
    }
    if (d.moved) {
      cam.current = { ...cam.current, x: d.cx + dx, y: d.cy + dy };
      apply();
    }
  };
  const onPointerUp = () => {
    drag.current.down = false;
    setGrabbing(false);
    // "moved" se limpia después del click para que no abra un área al soltar
    setTimeout(() => (drag.current.moved = false), 0);
  };

  /* ------------------------------------------------- abrir / cerrar áreas */

  const cardRect = (areaId: number): Rect | null => {
    const el = document.querySelector(`[data-area="${areaId}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };

  const focusArea = useCallback(
    (areaId: number, k = Math.max(cam.current.k, 1.05)) => {
      const n = layout.byId.get(areaId);
      if (!n) return Promise.resolve();
      return animateTo(camFor({ x: n.x, y: n.y, w: NW, h: NH }, clamp(k, MIN_K, 1.25)), 600);
    },
    [layout, animateTo, camFor],
  );

  const openArea = useCallback(
    async (areaId: number) => {
      if (detail) {
        setDetail({ areaId, rect: detail.rect });
        focusArea(areaId);
        return;
      }
      await focusArea(areaId);
      setDetail({ areaId, rect: cardRect(areaId) });
    },
    [detail, focusArea],
  );

  const closeArea = useCallback(() => {
    if (!detail) return;
    setExitRect(cardRect(detail.areaId));
    setDetail(null);
  }, [detail]);

  const pickPerson = useCallback(
    async (p: Person) => {
      if (detail?.areaId !== p.area_id) await openArea(p.area_id);
      setTimeout(() => setPerson(p), detail ? 0 : 280);
    },
    [detail, openArea],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (person) setPerson(null);
      else if (detail) closeArea();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [person, detail, closeArea]);

  const detailArea = detail ? idx.areaById.get(detail.areaId) : undefined;
  const rootCount = data.areas.filter((a) => a.parent_id == null).length;

  const openRef = useRef(openArea);
  openRef.current = openArea;
  const selectedId = detail?.areaId;

  // Las tarjetas solo se vuelven a dibujar si cambian los datos (no en cada cuadro de zoom)
  const cards = useMemo(
    () =>
      layout.nodes.map((n) => {
        const a = n.area;
        const people = idx.peopleByArea.get(a.id)?.length ?? 0;
        const subs = idx.childAreas.get(a.id)?.length ?? 0;
        const head = idx.headOf(a.id);
        const selected = selectedId === a.id;
        const showPeople = idx.showsPeople(a, people);
        const plain = !showPeople && !subs; // solo el nombre
        return (
          <button
            key={a.id}
            data-area={a.id}
            className={`area-card ${selected ? 'selected' : ''} ${n.depth === 0 && rootCount === 1 ? 'root' : ''} ${plain ? 'plain' : ''}`}
            style={
              { left: n.x, top: n.y, width: NW, height: NH, '--c': a.color, '--fg': readableText(a.color) } as CSSProperties
            }
            onClick={() => {
              if (!drag.current.moved) openRef.current(a.id);
            }}
            title={`Ver ${a.name}`}
          >
            <span className="area-name">{a.name}</span>
            {!plain && (
              <span className="area-meta">
                {showPeople && (
                  <span>
                    <Users size={14} /> {people}
                  </span>
                )}
                {subs > 0 && (
                  <span>
                    <Layers size={14} /> {subs}
                  </span>
                )}
                {head && <span className="area-head" title={`${headLabel(head)}: ${head.name}`}>{head.name}</span>}
              </span>
            )}
          </button>
        );
      }),
    [layout, idx, selectedId, rootCount],
  );

  // Títulos de las filas aparte (ej. "Empresas del Grupo")
  const rowLabels = layout.labels.map((n) => (
    <button
      key={n.area.id}
      data-area={n.area.id}
      className="row-label"
      style={{ left: n.x, top: n.y, height: LABEL_H, '--c': n.area.color } as CSSProperties}
      onClick={() => {
        if (!drag.current.moved) openRef.current(n.area.id);
      }}
      title={`Ver ${n.area.name}`}
    >
      {n.area.name}
    </button>
  ));

  const regions = layout.regions.map((r, i) => {
    const n = idx.total(r.area.id);
    return (
      <button
        key={r.area.id}
        data-region={i}
        className={`region ${r.kind}`}
        style={
          { left: r.x, top: r.y, width: r.w, height: r.h, '--c': r.area.color, '--fg': readableText(r.area.color), '--size': `${r.size}px` } as CSSProperties
        }
        onClick={() => {
          if (drag.current.moved) return;
          if (r.kind === 'trunk') openRef.current(r.area.id);
          else zoomToRegion(r);
        }}
        title={r.kind === 'trunk' ? `Ver ${r.area.name}` : `Acercar a ${r.area.name}`}
      >
        {r.mini.length > 1 && (
          <svg className="region-mini" viewBox={`${r.target.x} ${r.target.y} ${r.target.w} ${r.target.h}`} aria-hidden="true">
            {r.mini.map((m, j) => (
              <rect key={j} x={m.x} y={m.y} width={NW} height={NH} rx={24} />
            ))}
          </svg>
        )}
        <span className="region-title">
          {r.lines.map((l, j) => (
            <span key={j}>{l}{' '}</span>
          ))}
          {r.kind === 'main' && n > 0 && <small>{n} {n === 1 ? 'persona' : 'personas'}</small>}
        </span>
      </button>
    );
  });
  const showRegions = grouped && overview && layout.regions.length > 0;

  /* ------------------------------------------------------------- render */

  return (
    <div className="map-screen">
      <header className="topbar">
        <div className="brand">
          <BrandLogo url={data.settings.logo_url} />
          <span className="brand-text">
            <strong>{data.settings.company_name}</strong>
            <small>Organigrama · {data.people.length} personas · {data.areas.length} áreas</small>
          </span>
        </div>
        <SearchBox data={data} idx={idx} onPickArea={(a: Area) => openArea(a.id)} onPickPerson={pickPerson} />
        <div className="top-actions">
          {user.role === 'admin' && (
            <button className="btn ghost" onClick={onAdmin}>
              <Settings size={17} /> <span className="hide-sm">Administrar</span>
            </button>
          )}
          <ThemeToggle />
          <div className="user-pill" title={user.username}>
            <span className="user-initial">{user.name[0]?.toUpperCase()}</span>
            <span className="hide-sm">{user.name}</span>
          </div>
          <button className="icon-btn" onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión">
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <div
        ref={vpRef}
        className={`viewport ${grabbing ? 'grabbing' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest('.area-card, .row-label, .region')) zoomBy(1.6);
        }}
      >
        <div className="parallax">
          <div ref={worldRef} className={`world ${far ? 'far' : ''} ${showRegions ? 'overview' : ''}`} style={{ width: layout.width, height: layout.height }}>
            <svg className="edges" width={layout.width} height={layout.height} aria-hidden="true">
              {layout.edges.map((e, i) => (
                <path key={i} d={e.d} style={e.color ? { stroke: e.color } : undefined} />
              ))}
            </svg>
            {layout.regions.length > 0 && (
              <svg className="region-edges" width={layout.width} height={layout.height} aria-hidden="true">
                {layout.regionEdges.map((d, i) => (
                  <path key={i} d={d} />
                ))}
              </svg>
            )}
            {rowLabels}
            {cards}
            {regions}
          </div>
        </div>

        {data.areas.length === 0 && (
          <div className="map-empty">
            <Network size={40} />
            <h2>El organigrama aún está vacío</h2>
            <p>
              {user.role === 'admin'
                ? 'Empieza creando la primera área desde el panel de administración.'
                : 'El administrador todavía no ha registrado las áreas de la empresa.'}
            </p>
            {user.role === 'admin' && (
              <button className="btn primary" onClick={onAdmin}>
                <Settings size={17} /> Ir a administración
              </button>
            )}
          </div>
        )}
      </div>

      {data.areas.length > 0 && (
        <>
          {layout.regions.length > 0 && (
            <button
              className="btn ghost view-btn"
              onClick={toggleGrouped}
              title={grouped ? 'Ver todos los cuadros, sin agruparlos en bloques' : 'Agrupar en bloques por área al alejarse'}
            >
              {grouped ? <Network size={17} /> : <LayoutGrid size={17} />}
              {grouped ? 'Ver organigrama completo' : 'Ver por áreas'}
            </button>
          )}
          <div className="zoom-ctl" role="group" aria-label="Zoom">
            <button className="icon-btn" onClick={() => zoomBy(1.35)} aria-label="Acercar">
              <Plus size={18} />
            </button>
            <span className="zoom-val">{zoomPct}%</span>
            <button className="icon-btn" onClick={() => zoomBy(1 / 1.35)} aria-label="Alejar">
              <Minus size={18} />
            </button>
            <button className="icon-btn" onClick={recenter} aria-label="Centrar organigrama" title="Centrar organigrama (tecla C)">
              <LocateFixed size={17} />
            </button>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {lost ? (
              <motion.button
                key="center"
                className="btn primary center-btn"
                onClick={recenter}
                initial={{ opacity: 0, y: 12, x: '-50%' }}
                animate={{ opacity: 1, y: 0, x: '-50%' }}
                exit={{ opacity: 0, y: 12, x: '-50%' }}
                transition={{ duration: 0.2 }}
              >
                <LocateFixed size={17} /> Centrar organigrama
              </motion.button>
            ) : (
              <motion.div
                key="hint"
                className="map-hint"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                {showRegions
                  ? 'Clic en un bloque para acercarte a esa área · Arrastra para moverte'
                  : 'Arrastra para moverte · Rueda para acercar · Clic en un área para abrirla'}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      <AnimatePresence custom={exitRect}>
        {detail && detailArea && (
          <AreaDetail
            key="detail"
            area={detailArea}
            idx={idx}
            rect={detail.rect}
            highlightId={person?.id}
            onClose={closeArea}
            onSelectArea={openArea}
            onSelectPerson={setPerson}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {person && (
          <PersonCard
            key="person"
            person={person}
            idx={idx}
            onClose={() => setPerson(null)}
            onSelectPerson={(p) => {
              if (p.area_id !== person.area_id) openArea(p.area_id);
              setPerson(p);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
