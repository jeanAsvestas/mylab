import type { PublicUser } from '@mylab/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { onUnauthenticated } from '../api/client';
import { authApi } from '../api/endpoints';
import { AuthContext, type AuthContextValue, type AuthState } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    onUnauthenticated(() => setState({ status: 'anonymous' }));
    authApi
      .me()
      .then(({ user }) => setState({ status: 'authenticated', user }))
      .catch(() => setState({ status: 'anonymous' }));
    return () => onUnauthenticated(null);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const { user } = await authApi.login({ username, password });
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setState({ status: 'anonymous' });
    }
  }, []);

  const setUser = useCallback((user: PublicUser) => {
    setState({ status: 'authenticated', user });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ state, login, logout, setUser }),
    [state, login, logout, setUser],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
