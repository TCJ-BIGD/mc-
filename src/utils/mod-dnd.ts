// Shared drag-and-drop contract for moving a mod out of the floating "mod crate"
// onto an instance's mod list.
//
// The crate lives in the launcher shell (main-layout) and lists mods that are
// already installed in some local instance. Dragging one of those rows is an
// in-app HTML5 drag — NOT an OS file drag — so it does not interfere with the
// Tauri `onDragDropEvent` handlers (`useFileDnD`) that import real files from
// the file manager. We tag the payload with a custom MIME type and fall back to
// plain text so the drop target can recognise crate drags and ignore everything
// else (e.g. OS file drops, which carry the `"Files"` type instead).

export const MOD_DRAG_MIME = "application/x-sdcl-mod-path";
