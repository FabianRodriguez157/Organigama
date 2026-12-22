import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Layers, Search, X } from 'lucide-react';
import type { Area, OrgData, Person } from '../types';
import type { OrgIndex } from '../org';
import { norm } from '../utils';
import Avatar from './Avatar';

type Result = { type: 'area'; area: Area } | { type: 'person'; person: Person; area?: Area };

export default function SearchBox({
  data,
  idx,
  onPickArea,
  onPickPerson,
}: {
  data: OrgData;
  idx: OrgIndex;
  onPickArea: (a: Area) => void;
  onPickPerson: (p: Person) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K o "/" para enfocar el buscador
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select');
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo<Result[]>(() => {
    const n = norm(q.trim());
    if (n.length < 2) return [];
    const words = n.split(/\s+/);
    const match = (s: string) => words.every((w) => s.includes(w));
    const areas: Result[] = data.areas
      .filter((a) => match(norm(a.name)))
      .slice(0, 4)
      .map((area) => ({ type: 'area', area }));
    const people: Result[] = idx.appearances
      .filter((p) => match(norm(`${p.name} ${p.position} ${p.email} ${idx.areaById.get(p.area_id)?.name ?? ''}`)))
      .slice(0, 8)
      .map((person) => ({ type: 'person', person, area: idx.areaById.get(person.area_id) }));
    return [...areas, ...people];
  }, [q, data, idx]);

  useEffect(() => setActive(0), [q]);

  const pick = (r: Result) => {
    if (r.type === 'area') onPickArea(r.area);
    else onPickPerson(r.person);
    setOpen(false);
    setQ('');
    inputRef.current?.blur();
  };

  return (
    <div className="search">
      <Search size={18} className="search-icon" />
      <input
        ref={inputRef}
        value={q}
        placeholder="Buscar persona, cargo, correo o área…"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && results[active]) {
            pick(results[active]);
          } else if (e.key === 'Escape') {
            setQ('');
            inputRef.current?.blur();
          }
        }}
        aria-label="Buscar en el organigrama"
      />
      {q ? (
        <button className="icon-btn search-clear" onClick={() => setQ('')} aria-label="Limpiar búsqueda">
          <X size={16} />
        </button>
      ) : (
        <kbd className="search-kbd">Ctrl K</kbd>
      )}
      <AnimatePresence>
        {open && q.trim().length >= 2 && (
          <motion.div
            className="search-results"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
          >
            {results.length === 0 && <div className="search-empty">Sin resultados para “{q}”</div>}
            {results.map((r, i) => (
              <button
                key={r.type === 'area' ? `a${r.area.id}` : `p${r.person.id}-${r.person.area_id}`}
                className={`search-item ${i === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
              >
                {r.type === 'area' ? (
                  <>
                    <span className="search-area-icon" style={{ background: r.area.color }}>
                      <Layers size={16} />
                    </span>
                    <span className="si-text">
                      <strong>{r.area.name}</strong>
                      <small>
                        Área
                        {idx.showsPeople(r.area, idx.total(r.area.id)) && ` · ${idx.total(r.area.id)} ${idx.total(r.area.id) === 1 ? 'persona' : 'personas'}`}
                      </small>
                    </span>
                  </>
                ) : (
                  <>
                    <Avatar name={r.person.name} color={r.area?.color ?? '#64748b'} size={34} />
                    <span className="si-text">
                      <strong>{r.person.name}</strong>
                      <small>
                        {r.person.position}
                        {r.area ? ` · ${r.area.name}` : ''}
                      </small>
                    </span>
                  </>
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
