/**
 * Auth context — React context for managing authentication state.
 *
 * Stores the JWT token and username in localStorage, provides login/logout
 * functions, and exposes the auth state to all child components via context.
 */

"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

/** Shape of the auth state stored in context */
interface AuthState {
  /** JWT access token (null when not logged in) */
  token: string | null;
  /** Display name of the logged-in user */
  username: string | null;
  /** Whether the auth state has been loaded from localStorage */
  isReady: boolean;
}

/** Shape of the auth context value provided to consumers */
interface AuthContextValue extends AuthState {
  /** Store a new token + username after successful login/register */
  login: (token: string, username: string) => void;
  /** Clear the auth state and redirect to /login */
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const TOKEN_KEY = "infuse_token";
const USERNAME_KEY = "infuse_username";

/**
 * AuthProvider — wraps the app to provide auth state to all children.
 *
 * On mount, reads any existing token/username from localStorage.
 * Provides login() and logout() functions for child components.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    token: null,
    username: null,
    isReady: false,
  });

  // Load persisted auth state from localStorage on initial mount
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    const username = localStorage.getItem(USERNAME_KEY);
    setState({
      token: token || null,
      username: username || null,
      isReady: true,
    });
  }, []);

  /** Save auth credentials after a successful login or registration */
  const login = useCallback((token: string, username: string) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USERNAME_KEY, username);
    setState({ token, username, isReady: true });
  }, []);

  /** Clear auth credentials and redirect to the login page */
  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USERNAME_KEY);
    setState({ token: null, username: null, isReady: true });
    window.location.href = "/login";
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * useAuth — hook for consuming auth context in any component.
 *
 * Must be used within an AuthProvider. Returns the current auth state
 * plus login/logout functions.
 *
 * @throws Error if used outside of an AuthProvider.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
