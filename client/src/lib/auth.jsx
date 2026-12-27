import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));

  const signOut = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    window.addEventListener('krikbuzz:signed-out', signOut);
    if (getToken()) api('/auth/me').then((r) => setUser(r.user)).catch(() => {}).finally(() => setChecking(false));
    return () => window.removeEventListener('krikbuzz:signed-out', signOut);
  }, [signOut]);

  const value = useMemo(() => ({
    user,
    checking,
    signOut,
    enter: async (mode, details) => {
      const result = await api(`/auth/${mode}`, { method: 'POST', body: details });
      setToken(result.token);
      setUser(result.user);
    },
  }), [user, checking, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
