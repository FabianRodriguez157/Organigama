import { useCallback, useEffect, useState, useRef } from 'react';
import { api, ApiError } from './api';
import type { OrgData, Settings, User } from './types';
import DotsBackground from './components/DotsBackground';
import Login from './components/Login';
import MapView from './components/MapView';
import AdminPanel from './admin/AdminPanel';
import { UiProvider } from './components/ui';

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [data, setData] = useState<OrgData | null>(null);
  const [view, setView] = useState<'map' | 'admin'>('map');
  const [brand, setBrand] = useState<Settings>({ company_name: '', logo_url: null });
  const company = brand.company_name;

  useEffect(() => {
    api<{ user: User | null }>('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null));
    api<Settings>('/public/settings').then(setBrand).catch(() => {});
  }, []);

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    try {
      const n = ++loadSeq.current;
      const d = await api<OrgData>('/org');
      if (n !== loadSeq.current) return; // ya hay una carga más reciente en camino
      setData(d);
      setBrand(d.settings);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setUser(null);
    }
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  useEffect(() => {
    document.title = company ? `Organigrama · ${company}` : 'Organigrama';
  }, [company]);

  // El logo de la empresa también se usa como icono de la pestaña
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    link.dataset.default ??= link.href;
    link.href = brand.logo_url ?? link.dataset.default;
  }, [brand.logo_url]);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setData(null);
    setView('map');
  };

  let screen;
  if (user === undefined || (user && !data)) screen = <div className="boot"><div className="spinner" /></div>;
  else if (!user) screen = <Login company={company} logo={brand.logo_url} onLogin={setUser} />;
  else if (view === 'admin' && user.role === 'admin')
    screen = <AdminPanel data={data!} user={user} reload={load} onExit={() => setView('map')} onLogout={logout} />;
  else screen = <MapView data={data!} user={user} onAdmin={() => setView('admin')} onLogout={logout} />;

  return (
    <UiProvider>
      <DotsBackground />
      {screen}
    </UiProvider>
  );
}
