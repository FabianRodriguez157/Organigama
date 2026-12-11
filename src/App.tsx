import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';
import type { OrgData, User } from './types';
import DotsBackground from './components/DotsBackground';
import Login from './components/Login';
import MapView from './components/MapView';
import AdminPanel from './admin/AdminPanel';
import { UiProvider } from './components/ui';

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [data, setData] = useState<OrgData | null>(null);
  const [view, setView] = useState<'map' | 'admin'>('map');
  const [company, setCompany] = useState('');

  useEffect(() => {
    api<{ user: User | null }>('/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null));
    api<{ company_name: string }>('/public/settings').then((s) => setCompany(s.company_name)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api<OrgData>('/org');
      setData(d);
      setCompany(d.settings.company_name);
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

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setData(null);
    setView('map');
  };

  let screen;
  if (user === undefined || (user && !data)) screen = <div className="boot"><div className="spinner" /></div>;
  else if (!user) screen = <Login company={company} onLogin={setUser} />;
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
