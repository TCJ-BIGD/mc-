// Plain Node has no window / __TAURI_INTERNALS__, so the frog's remote path
// must degrade to its local deterministic router. That is exactly the
// fallback behaviour the unit tests assert.
export const isDev = true;
export const isProd = false;
export const isTauri = () => false;
