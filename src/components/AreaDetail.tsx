import { useMemo, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, Layers, Search, Users, X } from 'lucide-react';
import { headLabel, positionsOf, type Area, type Person, type Rect } from '../types';
import { peopleTree, type OrgIndex, type PNode } from '../org';
import { norm, readableText } from '../utils';
import Avatar from './Avatar';

function PersonChip({ p, color, highlight, onClick }: { p: Person; color: string; highlight: boolean; onClick: () => void }) {
  return (
    <button className={`person-chip ${p.is_head ? 'head' : ''} ${highlight ? 'hl' : ''}`} onClick={onClick}>
      <Avatar name={p.name} color={color} size={p.is_head ? 46 : 38} />
      <span className="chip-text">
        <strong>{p.name}</strong>
        {positionsOf(p.position).map((c, i) => (
          <small key={i}>{c}</small>
        ))}
      </span>
      {p.is_head ? <span className="badge">{headLabel(p)}</span> : null}
    </button>
  );
}

function TreeNode({ node, color, hl, onPick }: { node: PNode; color: string; hl?: number; onPick: (p: Person) => void }) {
  const kids = node.children;
  const leafGroup = kids.length > 3 && kids.every((k) => k.children.length === 0);
  return (
    <div className="pt-node">
      <PersonChip p={node.p} color={color} highlight={hl === node.p.id} onClick={() => onPick(node.p)} />
      {kids.length > 0 &&
        (leafGroup ? (
          <div className="pt-group">
            <div className="pt-grid">
              {kids.map((k) => (
                <PersonChip key={k.p.id} p={k.p} color={color} highlight={hl === k.p.id} onClick={() => onPick(k.p)} />
              ))}
            </div>
          </div>
        ) : (
          <div className="pt-children">
            {kids.map((k) => (
              <TreeNode key={k.p.id} node={k} color={color} hl={hl} onPick={onPick} />
            ))}
          </div>
        ))}
    </div>
  );
}

export const panelTarget = () => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(1240, vw - 32);
  return { left: (vw - w) / 2, top: Math.min(86, vh * 0.1), width: w, height: vh - Math.min(86, vh * 0.1) - 20 };
};

const variants = {
  from: (r: Rect | null) =>
    r
      ? { left: r.x, top: r.y, width: r.w, height: r.h, opacity: 1, borderRadius: 18 }
      : { ...panelTarget(), opacity: 0, borderRadius: 24 },
  to: () => ({ ...panelTarget(), opacity: 1, borderRadius: 24 }),
};

export default function AreaDetail({
  area,
  idx,
  rect,
  highlightId,
  onClose,
  onSelectArea,
  onSelectPerson,
}: {
  area: Area;
  idx: OrgIndex;
  rect: Rect | null;
  highlightId?: number;
  onClose: () => void;
  onSelectArea: (id: number) => void;
  onSelectPerson: (p: Person) => void;
}) {
  const [filter, setFilter] = useState('');
  const people = idx.peopleByArea.get(area.id) ?? [];
  const subAreas = (idx.childAreas.get(area.id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const ancestors = idx.ancestors(area.id);
  const tree = useMemo(() => peopleTree(people), [people]);
  const fg = readableText(area.color);

  const filtered = useMemo(() => {
    const n = norm(filter.trim());
    if (!n) return null;
    return people.filter((p) => norm(`${p.name} ${p.position} ${p.email}`).includes(n));
  }, [filter, people]);

  return (
    <motion.div className="detail-layer" initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div
        className="detail-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        onClick={onClose}
      />
      <motion.section
        className="detail-panel"
        role="dialog"
        aria-modal="true"
        aria-label={area.name}
        custom={rect}
        variants={variants}
        initial="from"
        animate="to"
        exit="from"
        transition={{ type: 'spring', stiffness: 210, damping: 28, mass: 0.9 }}
        style={{ '--c': area.color, '--fg': fg } as CSSProperties}
      >
        <header className="detail-head">
          <div className="detail-head-inner">
            {ancestors.length > 0 && (
              <nav className="crumbs" aria-label="Ruta del área">
                {ancestors.map((a) => (
                  <span key={a.id}>
                    <button onClick={() => onSelectArea(a.id)}>{a.name}</button>
                    <ChevronRight size={14} />
                  </span>
                ))}
              </nav>
            )}
            <motion.h2 key={area.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              {area.name}
            </motion.h2>
            {area.description && <p className="detail-desc">{area.description}</p>}
            <div className="detail-stats">
              {idx.showsPeople(area, people.length) && (
                <span>
                  <Users size={15} /> {people.length} {people.length === 1 ? 'persona' : 'personas'}
                </span>
              )}
              {subAreas.length > 0 && (
                <span>
                  <Layers size={15} /> {subAreas.length} {subAreas.length === 1 ? 'subárea' : 'subáreas'}
                  {idx.showsPeople(area, idx.total(area.id)) && ` · ${idx.total(area.id)} en total`}
                </span>
              )}
            </div>
          </div>
          <button className="icon-btn on-color detail-close" onClick={onClose} aria-label="Cerrar área">
            <X size={22} />
          </button>
        </header>

        <motion.div
          key={area.id}
          className="detail-body"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { delay: 0.18, duration: 0.3 } }}
        >
          <div className="detail-toolbar">
            {subAreas.length > 0 && (
              <div className="subareas">
                <span className="label">Subáreas</span>
                {subAreas.map((s) => (
                  <button key={s.id} className="sub-chip" onClick={() => onSelectArea(s.id)} style={{ '--c': s.color } as CSSProperties}>
                    <span className="dot" />
                    {s.name}
                    {idx.showsPeople(s, idx.total(s.id)) && <small>{idx.total(s.id)}</small>}
                  </button>
                ))}
              </div>
            )}
            {people.length > 6 && (
              <label className="detail-filter">
                <Search size={16} />
                <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar en esta área…" />
              </label>
            )}
          </div>

          <div className="people-scroll">
            {people.length === 0 && subAreas.length === 0 ? (
              <div className="empty">
                {area.no_people ? <Layers size={32} /> : <Users size={32} />}
                <p>{area.no_people ? 'Este cuadro es parte de la estructura y no lleva personas.' : 'Esta área todavía no tiene personas registradas.'}</p>
              </div>
            ) : people.length === 0 ? null : filtered ? (
              <div className="pt-grid flat">
                {filtered.length === 0 && <p className="muted">Nadie coincide con “{filter}”.</p>}
                {filtered.map((p) => (
                  <PersonChip key={p.id} p={p} color={area.color} highlight={p.id === highlightId} onClick={() => onSelectPerson(p)} />
                ))}
              </div>
            ) : (
              <div className="people-canvas">
                {tree.map((n) => (
                  <TreeNode key={n.p.id} node={n} color={area.color} hl={highlightId} onPick={onSelectPerson} />
                ))}
              </div>
            )}
            {!filtered && subAreas.length > 0 && (
              <div className={`sub-section ${people.length ? 'low' : ''}`}>
                <h3>Áreas que dependen de {area.name}</h3>
                <div className="sub-cards">
                  {subAreas.map((s) => (
                    <button
                      key={s.id}
                      className="sub-card"
                      style={{ '--c': s.color, '--fg': readableText(s.color) } as CSSProperties}
                      onClick={() => onSelectArea(s.id)}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.section>
    </motion.div>
  );
}
