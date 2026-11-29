import type { PublicUser } from '@mylab/shared';
import { createContext, useContext } from 'react';

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: PublicUser };

export interface AuthContextValue {
  state: AuthState;
  login(username: string, password: string): Promise<PublicUser>;
  logout(): Promise<void>;
  /** Replace the cached current user, e.g. after a password change. */
  setUser(user: PublicUser): void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** For components rendered behind <RequireAuth>. */
export function useCurrentUser(): PublicUser {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('No authenticated user');
  return state.user;
}
