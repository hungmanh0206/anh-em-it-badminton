import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Where the sign-in is kept. "Ghi nhớ đăng nhập" on (the default) keeps it in localStorage, so it survives closing the
// browser; off keeps it in sessionStorage, so it ends with the tab. Reads look in both, and sign-out clears both. With
// site data blocked, the storages throw; the session then lives in memory for the visit instead of breaking sign-in.
const REMEMBER_KEY = "aemit-remember-login";
const memorySession = new Map<string, string>();
type WebStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (kind: "local" | "session"): WebStorage | null => {
  try { return typeof window === "undefined" ? null : kind === "local" ? window.localStorage : window.sessionStorage; } catch { return null; }
};
const attempt = <T,>(run: () => T, fallback: T) => { try { return run(); } catch { return fallback; } };
const remembers = () => attempt(() => store("local")?.getItem(REMEMBER_KEY) !== "0", true);

/** Called before signing in: true keeps the sign-in after the browser closes, false ends it with the tab. */
export function setRememberLogin(remember: boolean) {
  attempt(() => store("local")?.setItem(REMEMBER_KEY, remember ? "1" : "0"), undefined);
}

const authStorage = {
  getItem: (key: string) => attempt(() => store("local")?.getItem(key) ?? store("session")?.getItem(key) ?? memorySession.get(key) ?? null, memorySession.get(key) ?? null),
  setItem: (key: string, value: string) => {
    memorySession.set(key, value);
    const [keep, drop] = remembers() ? ["local", "session"] as const : ["session", "local"] as const;
    attempt(() => store(keep)?.setItem(key, value), undefined);
    attempt(() => store(drop)?.removeItem(key), undefined);
  },
  removeItem: (key: string) => {
    memorySession.delete(key);
    attempt(() => store("local")?.removeItem(key), undefined);
    attempt(() => store("session")?.removeItem(key), undefined);
  },
};

export const supabase = url && anonKey ? createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, storage: authStorage },
}) : null;

export function requireSupabase() {
  if (!supabase) throw new Error("Supabase chưa được cấu hình. Kiểm tra biến môi trường.");
  return supabase;
}
