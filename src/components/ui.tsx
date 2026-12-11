import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

type Toast = { id: number; text: string; kind: 'ok' | 'error' };
type ConfirmOpts = { title: string; message?: string; confirmText?: string; danger?: boolean };
type Ctx = {
  toast: (text: string, kind?: 'ok' | 'error') => void;
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
};

const UiContext = createContext<Ctx>({ toast: () => {}, confirm: async () => false });
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<(v: boolean) => void>(undefined);
  const nextId = useRef(1);

  const toast = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5200 : 2800);
  }, []);

  const confirm = useCallback((opts: ConfirmOpts) => {
    setDialog(opts);
    return new Promise<boolean>((resolve) => (resolver.current = resolve));
  }, []);

  const answer = (v: boolean) => {
    resolver.current?.(v);
    setDialog(null);
  };

  return (
    <UiContext.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              className={`toast ${t.kind}`}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
            >
              {t.kind === 'ok' ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {dialog && (
          <motion.div className="modal-wrap" key="confirm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="modal-backdrop" onClick={() => answer(false)} />
            <motion.div
              className="confirm-box"
              role="alertdialog"
              aria-modal="true"
              initial={{ scale: 0.92, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 6 }}
            >
              <div className={`confirm-icon ${dialog.danger ? 'danger' : ''}`}>
                <AlertTriangle size={22} />
              </div>
              <h3>{dialog.title}</h3>
              {dialog.message && <p>{dialog.message}</p>}
              <div className="confirm-actions">
                <button className="btn ghost" onClick={() => answer(false)}>Cancelar</button>
                <button className={`btn ${dialog.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => answer(true)}>
                  {dialog.confirmText ?? 'Aceptar'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </UiContext.Provider>
  );
}
