import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { NotificationRecord, SystemStatus, User } from '@trace/shared';
import { api } from '../services/api';

interface AppContextValue {
  user: User | null;
  demoModeEnabled: boolean;
  demoPersonas: User[];
  systemStatus: SystemStatus | null;
  notifications: NotificationRecord[];
  unreadCount: number;
  loading: boolean;
  refreshAll: () => Promise<void>;
  switchDemoPersona: (personaId: string) => Promise<void>;
  logout: () => Promise<void>;
  resetDemoData: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [demoModeEnabled, setDemoModeEnabled] = useState(true);
  const [demoPersonas, setDemoPersonas] = useState<User[]>([]);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshAll = useCallback(async () => {
    try {
      const [authRes, statusRes] = await Promise.all([api.getAuthMe(), api.getSystemStatus()]);
      setUser(authRes.user);
      setDemoModeEnabled(authRes.demoModeEnabled);
      setDemoPersonas(authRes.demoPersonas);
      setSystemStatus(statusRes);

      if (authRes.user) {
        const notifRes = await api.listNotifications();
        setNotifications(notifRes.notifications);
      } else {
        setNotifications([]);
      }
    } catch {
      // Keep graceful state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const switchDemoPersona = useCallback(
    async (personaId: string) => {
      const res = await api.switchDemoPersona(personaId);
      setUser(res.user);
      const notifRes = await api.listNotifications();
      setNotifications(notifRes.notifications);
    },
    [],
  );

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
    setNotifications([]);
  }, []);

  const resetDemoData = useCallback(async () => {
    await api.resetDemo();
    await refreshAll();
  }, [refreshAll]);

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <AppContext.Provider
      value={{
        user,
        demoModeEnabled,
        demoPersonas,
        systemStatus,
        notifications,
        unreadCount,
        loading,
        refreshAll,
        switchDemoPersona,
        logout,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
