// Unit tests run in plain Node, not inside the Tauri webview. A test that
// accidentally reaches a backend command should fail loudly instead of
// silently hanging on an IPC bridge that does not exist.
export const invoke = async () => {
  throw new Error("Tauri invoke is unavailable in unit tests");
};
