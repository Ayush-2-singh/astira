import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, USE_MOCK, SESSION_EXPIRED_EVENT } from "@/lib/api";
import type { User } from "@/lib/types";

type AuthContextValue = {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Demo mode pretends somebody is always signed in; live mode starts empty. */
const DEMO_USER: User = {
  id: "u1",
  name: "LAPETOS-Admin",
  role: "Administrator",
  centre: "13817 · LAPETOS HEALTHCARE",
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => api.sessionUser() ?? (USE_MOCK ? DEMO_USER : null));

  // A 401 from any request clears the stored token; drop the in-memory user too
  // so the shell shows the sign-in screen instead of a half-broken workspace.
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = async (email: string, password: string) => {
    setUser(await api.login(email, password));
  };

  const logout = () => {
    api.logout();
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, login, logout, isAuthenticated: !!user }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
