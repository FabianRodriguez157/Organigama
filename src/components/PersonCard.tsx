import { motion } from 'framer-motion';
import { Copy, Mail, Phone, X } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { headLabel, positionsOf, type Person } from '../types';
import type { OrgIndex } from '../org';
import Avatar from './Avatar';
import { useUi } from './ui';

function InfoRow({ icon, label, value, href }: { icon: ReactNode; label: string; value: string; href?: string }) {
  const { toast } = useUi();
  if (!value) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copiado`);
    } catch {
      toast('No se pudo copiar', 'error');
    }
  };
  return (
    <div className="info-row">
      <span className="info-icon">{icon}</span>
      <span className="info-text">
        <small>{label}</small>
        {href ? <a href={href}>{value}</a> : <span>{value}</span>}
      </span>
      <button className="icon-btn" onClick={copy} title={`Copiar ${label.toLowerCase()}`} aria-label={`Copiar ${label.toLowerCase()}`}>
        <Copy size={16} />
      </button>
    </div>
  );
}

export default function PersonCard({
  person,
  idx,
  onClose,
  onSelectPerson,
}: {
  person: Person;
  idx: OrgIndex;
  onClose: () => void;
  onSelectPerson: (p: Person) => void;
}) {
  const area = idx.areaById.get(person.area_id);
  const color = area?.color ?? '#64748b';
  const others = idx.appearancesOf(person.id).filter((p) => p.area_id !== person.area_id);
  const ancestors = area ? idx.ancestors(area.id) : [];

  return (
    <motion.div className="modal-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <div className="modal-backdrop" onClick={onClose} />
      <motion.div
        className="person-card"
        role="dialog"
        aria-modal="true"
        aria-label={person.name}
        style={{ '--c': color } as CSSProperties}
        initial={{ opacity: 0, scale: 0.86, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.92, y: 12 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
      >
        <div className="pc-banner">
          <button className="icon-btn on-color" onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        <div className="pc-avatar">
          <Avatar name={person.name} color={color} size={88} />
        </div>
        <div className="pc-main">
          <h3>{person.name}</h3>
          <div className="pc-position">
            {(person.position ? positionsOf(person.position) : ['Sin cargo registrado']).map((c, i) => (
              <p key={i}>{c}</p>
            ))}
          </div>
          {area && (
            <div className="pc-area">
              <span className="dot" style={{ background: color }} />
              {[...ancestors.slice(-1).map((a) => a.name), area.name].join(' › ')}
              {person.is_head ? <span className="badge">{headLabel(person)}</span> : null}
            </div>
          )}
        </div>

        <div className="pc-rows">
          <InfoRow icon={<Phone size={18} />} label="Teléfono" value={person.phone} href={`tel:${person.phone.replace(/\s/g, '')}`} />
          <InfoRow icon={<Mail size={18} />} label="Correo" value={person.email} href={`mailto:${person.email}`} />
          {!person.phone && !person.email && <p className="muted center">Sin datos de contacto registrados.</p>}
        </div>

        {others.length > 0 && (
          <div className="pc-relations">
            <div>
              <h4>También está en</h4>
              <div className="mini-list">
                {others.map((o) => {
                  const a = idx.areaById.get(o.area_id);
                  return (
                    <button key={o.area_id} className="mini-person" onClick={() => onSelectPerson(o)}>
                      <span className="dot" style={{ background: a?.color }} />
                      <span>
                        <strong>{a?.name}</strong>
                        <small>{o.position}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
