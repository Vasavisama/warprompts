import React from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const NotificationsPage: React.FC = () => {
  const { user, notifications, refreshAll } = useApp();

  const handleMarkRead = async (id: string) => {
    await api.markNotificationRead(id);
    await refreshAll();
  };

  if (!user) {
    return (
      <div className="command-card p-8 text-center text-sm text-slate-300">
        Sign in or select a Demo Persona to view notifications.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Notifications</h1>
        <p className="mt-1 text-sm text-slate-400">
          Deduplicated, privacy-safe alerts dispatched by Agent D for {user.displayName}.
        </p>
      </div>

      {notifications.length === 0 ? (
        <div className="command-card p-8 text-center text-sm text-slate-400">
          No notifications for {user.displayName} yet.
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const targetPath =
              n.relatedEntityType === 'match'
                ? `/matches/${n.relatedEntityId}`
                : n.relatedEntityType === 'verification'
                  ? `/verification/${n.relatedEntityId}`
                  : n.relatedEntityType === 'recovery'
                    ? `/recovery/${n.relatedEntityId}`
                    : `/investigations/${n.relatedEntityId}`;

            return (
              <div
                key={n.id}
                className={`command-card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center ${
                  n.readAt ? 'opacity-75' : 'border-cyan-500/40'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-cyan-400" />
                    <span className="text-sm font-semibold text-white">{n.title}</span>
                    <StatusBadge value={n.type} />
                  </div>
                  <p className="text-xs text-slate-300">{n.body}</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link to={targetPath} className="command-btn-primary px-3 py-1.5 text-xs">
                    Open
                  </Link>
                  {!n.readAt && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(n.id)}
                      className="command-btn-secondary px-2.5 py-1.5 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" /> Read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
