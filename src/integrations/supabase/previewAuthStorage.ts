// Supabase browser auth storage. On Vercel this uses first-party localStorage;
// when browser storage is blocked, Supabase falls back to an in-memory session.
export interface PreviewAuthStorage {
  getItem: (key: string) => string | null | Promise<string | null>;
  setItem: (key: string, value: string) => void | Promise<void>;
  removeItem: (key: string) => void | Promise<void>;
}

export function brokeredPreviewStorage(): PreviewAuthStorage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const storage = window.localStorage;
    storage.getItem("__justcup_storage_probe__");
    return storage;
  } catch {
    return undefined;
  }
}
