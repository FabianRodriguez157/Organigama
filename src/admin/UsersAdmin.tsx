import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Loader2, ShieldCheck, Trash2, UserPlus, Eye } from 'lucide-react';
import { api } from '../api';
import type { User } from '../types';
import { useUi } from '../components/ui';

type Row = User & { created_at: string };

export default function UsersAdmin({ me }: { me: User }) {
  const { toast, confirm } = useUi();
  const [rows, setRows] = useState<Row[]>([]);
  const [f, setF] = useState({ username: '', name: '', password: '', role: 'viewer' as 'viewer' | 'admin' });
  const [busy, setBusy] = useState(false);
  const [resetFor, setResetFor] = useState<Row | null>(null);
  const [newPass, setNewPass] = useState('');

  const load = useCallback(() => {
    api<Row[]>('/users').then(setRows).catch((e) => toast(e.message, 'error'));
  }, [toast]);
  useEffect(load, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/users', { method: 'POST', body: f });
      toast(`Usuario ${f.username} creado`);
      setF({ username: '', name: '', password: '', role: 'viewer' });
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setRole = async (r: Row, role: 'admin' | 'viewer') => {
    try {
      await api(`/users/${r.id}`, { method: 'PUT', body: { role } });
      toast('Rol actualizado');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const remove = async (r: Row) => {
    const ok = await confirm({ title: `¿Eliminar el usuario “${r.username}”?`, message: 'Ya no podrá ingresar al organigrama.', confirmText: 'Eliminar', danger: true });
    if (!ok) return;
    try {
      await api(`/users/${r.id}`, { method: 'DELETE' });
      toast('Usuario eliminado');
      load();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const resetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetFor) return;
    try {
      await api(`/users/${resetFor.id}`, { method: 'PUT', body: { password: newPass } });
      toast(`Contraseña de ${resetFor.username} actualizada`);
      setResetFor(null);
      setNewPass('');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="admin-page">
      <div className="admin-columns">
        <section className="panel-card">
          <h2>Usuarios con acceso</h2>
          <p className="muted">
            Los <strong>lectores</strong> solo ven el organigrama. Los <strong>administradores</strong> además pueden editarlo.
          </p>
          <div className="table">
            {rows.map((r) => (
              <div className="table-row" key={r.id}>
                <span className="user-initial">{r.name[0]?.toUpperCase()}</span>
                <span className="grow">
                  <strong>{r.name}</strong>
                  <small>@{r.username}{r.id === me.id ? ' · tú' : ''}</small>
                </span>
                <select value={r.role} onChange={(e) => setRole(r, e.target.value as 'admin' | 'viewer')} aria-label="Rol">
                  <option value="viewer">Lector</option>
                  <option value="admin">Administrador</option>
                </select>
                <button className="icon-btn" title="Cambiar contraseña" onClick={() => setResetFor(r)}>
                  <KeyRound size={17} />
                </button>
                <button className="icon-btn danger" title="Eliminar" onClick={() => remove(r)} disabled={r.id === me.id}>
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </div>

          {resetFor && (
            <form className="inline-form" onSubmit={resetPassword}>
              <span>
                Nueva contraseña para <strong>{resetFor.username}</strong>
              </span>
              <input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} minLength={8} autoFocus required placeholder="Mínimo 8 caracteres" autoComplete="new-password" />
              <button className="btn primary">Guardar</button>
              <button type="button" className="btn ghost" onClick={() => setResetFor(null)}>
                Cancelar
              </button>
            </form>
          )}
        </section>

        <form className="panel-card" onSubmit={create}>
          <h2>
            <UserPlus size={20} /> Nuevo usuario
          </h2>
          <label className="field">
            <span>Nombre</span>
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required placeholder="Ej. Juan Pérez" />
          </label>
          <label className="field">
            <span>Usuario (para ingresar)</span>
            <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required placeholder="Ej. jperez" autoComplete="off" />
          </label>
          <label className="field">
            <span>Contraseña</span>
            <input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} placeholder="Mínimo 8 caracteres" autoComplete="new-password" />
          </label>
          <div className="field">
            <span>Rol</span>
            <div className="segmented">
              <button type="button" className={f.role === 'viewer' ? 'on' : ''} onClick={() => setF({ ...f, role: 'viewer' })}>
                <Eye size={16} /> Lector
              </button>
              <button type="button" className={f.role === 'admin' ? 'on' : ''} onClick={() => setF({ ...f, role: 'admin' })}>
                <ShieldCheck size={16} /> Administrador
              </button>
            </div>
          </div>
          <button className="btn primary block" disabled={busy}>
            {busy ? <Loader2 className="spin" size={17} /> : <UserPlus size={17} />} Crear usuario
          </button>
        </form>
      </div>
    </div>
  );
}
