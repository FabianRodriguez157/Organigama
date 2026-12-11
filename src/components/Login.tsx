import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import BrandLogo from './BrandLogo';
import { api } from '../api';
import type { User } from '../types';

export default function Login({ company, logo, onLogin }: { company: string; logo: string | null; onLogin: (u: User) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ user: User }>('/auth/login', { method: 'POST', body: { username, password } });
      onLogin(r.user);
    } catch (err) {
      setError((err as Error).message);
      setShake((s) => s + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <motion.form
        className="login-card"
        onSubmit={submit}
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{
          opacity: 1,
          y: 0,
          scale: 1,
          x: shake === 0 ? 0 : shake % 2 ? [0, -10, 10, -6, 6, 0] : [0, 10, -10, 6, -6, 0],
        }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <BrandLogo url={logo} size={28} className="login-logo" />
        <h1>Organigrama</h1>
        <p className="login-sub">{company || 'Bienvenido'}</p>

        <label className="field">
          <span>Usuario</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
        </label>
        <label className="field">
          <span>Contraseña</span>
          <div className="input-icon">
            <input
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>

        {error && <div className="form-error">{error}</div>}

        <button className="btn primary block" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : <LogIn size={18} />}
          Ingresar
        </button>
      </motion.form>
    </div>
  );
}
