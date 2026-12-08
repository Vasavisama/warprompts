import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';

export const AuthPage: React.FC = () => {
  const { user, demoModeEnabled, demoPersonas, switchDemoPersona, refreshAll, logout } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePersona = async (personaId: string) => {
    setBusy(true);
    setError(null);
    try {
      await switchDemoPersona(personaId);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch persona.');
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await api.login(email, password);
      } else {
        await api.register(email, displayName, password);
      }
      await refreshAll();
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Authentication &amp; Demo Access
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Use one-click Demo Personas for hackathon evaluation or sign in with standard credentials.
        </p>
      </div>

      {user && (
        <div className="command-card flex flex-wrap items-center justify-between gap-3 border-cyan-500/30 p-4">
          <div className="flex items-center gap-2.5 text-sm">
            <ShieldCheck className="h-5 w-5 text-cyan-400" />
            <span>
              Signed in as <strong className="text-white">{user.displayName}</strong> ({user.email} ·{' '}
              <span className="font-mono text-cyan-300">{user.role}</span>)
            </span>
          </div>
          <button type="button" onClick={() => void logout()} className="command-btn-secondary text-xs">
            Sign Out
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {demoModeEnabled && (
          <section className="command-card space-y-4 p-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Users className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white">Demo Personas (Clearly Labelled)</h2>
            </div>
            <p className="text-xs text-slate-400">
              Each persona has real server-side session cookies and strict role/ownership permissions.
            </p>
            <div className="space-y-3">
              {demoPersonas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePersona(p.id)}
                  className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left transition ${
                    user?.id === p.id
                      ? 'border-cyan-500/60 bg-cyan-950/25'
                      : 'border-slate-800 bg-[#060913] hover:border-cyan-500/40'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{p.displayName}</p>
                    <p className="text-xs text-slate-400">{p.personaLabel}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">{p.email}</p>
                  </div>
                  <span className="rounded-md border border-slate-700 px-2.5 py-1 font-mono text-[11px] uppercase text-cyan-300">
                    {p.role}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="command-card space-y-4 p-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              {mode === 'login' ? (
                <LogIn className="h-4 w-4 text-cyan-400" />
              ) : (
                <UserPlus className="h-4 w-4 text-cyan-400" />
              )}
              <h2 className="text-sm font-semibold text-white">
                {mode === 'login' ? 'Account Sign In' : 'Create Account'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              {mode === 'login' ? 'Need an account?' : 'Have an account?'}
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs text-slate-300">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="command-input"
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs text-slate-300">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="command-input"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs text-slate-300">
                Password (min 6 characters)
              </label>
              <input
                id="auth-password"
                type="password"
                minLength={6}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="command-input"
              />
            </div>
            <button type="submit" disabled={busy} className="command-btn-primary w-full">
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
