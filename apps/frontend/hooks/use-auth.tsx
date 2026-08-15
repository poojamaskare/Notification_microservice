'use client';

import { useRouter } from 'next/navigation';
import * as React from 'react';
import type { UserDto } from '@platform/contracts';
import { apiRequest, tokenStore } from '@/lib/api';

interface LoginResponse {
  accessToken: string;
  expiresIn: string;
  user: UserDto;
}

interface AuthContextValue {
  user: UserDto | null;
  /** False until the stored session has been read — prevents a login flash. */
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<UserDto | null>(null);
  const [ready, setReady] = React.useState(false);
  const router = useRouter();

  // sessionStorage is only available in the browser, so the session is restored
  // after hydration rather than during render.
  React.useEffect(() => {
    setUser(tokenStore.getUser<UserDto>());
    setReady(true);
  }, []);

  const login = React.useCallback(async (email: string, password: string) => {
    const { data } = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    tokenStore.set(data.accessToken);
    tokenStore.setUser(data.user);
    setUser(data.user);
  }, []);

  const logout = React.useCallback(() => {
    tokenStore.clear();
    setUser(null);
    router.replace('/login');
  }, [router]);

  const value = React.useMemo(() => ({ user, ready, login, logout }), [user, ready, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
