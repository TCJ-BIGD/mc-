import { OtherResourceType } from "@/enums/resource";

/**
 * Pure decision logic behind the "where should this download go?" modal.
 * Kept free of React / Tauri so the persistence and confirm rules can be
 * unit-tested in plain Node. The component is only responsible for state
 * and rendering.
 */

export interface StoredDest {
  kind: "instance" | "custom";
  id?: string;
  path: string;
}

export type DestMode = "instance" | "custom";

/** Minimal shape of localStorage, so tests can inject a fake store. */
export type StringStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const defaultStore = (): StringStore | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    // Accessing localStorage can throw in privacy modes.
    return null;
  }
};

export const storageKey = (resourceType: OtherResourceType): string =>
  `sdcl.downloadDest.${resourceType}`;

export const readStored = (
  resourceType: OtherResourceType,
  store: StringStore | null = defaultStore()
): StoredDest | null => {
  try {
    const raw = store?.getItem(storageKey(resourceType));
    return raw ? (JSON.parse(raw) as StoredDest) : null;
  } catch {
    // Corrupted JSON or a blocked store must not break the modal.
    return null;
  }
};

export const writeStored = (
  resourceType: OtherResourceType,
  dest: StoredDest | null,
  store: StringStore | null = defaultStore()
): void => {
  try {
    if (!store) return;
    if (dest) store.setItem(storageKey(resourceType), JSON.stringify(dest));
    else store.removeItem(storageKey(resourceType));
  } catch {
    // Privacy mode / quota exceeded: remembering is best-effort.
  }
};

/** The confirm button stays disabled until a real destination is known. */
export const canConfirm = (
  mode: DestMode,
  selectedInstanceId: string,
  instanceSubdir: string | null,
  customDir: string
): boolean =>
  mode === "instance"
    ? Boolean(selectedInstanceId) && Boolean(instanceSubdir)
    : Boolean(customDir);

export interface DestConfirm {
  /** Absolute directory the download task should write into. */
  dir: string;
  /** What to persist; null means "forget the remembered choice". */
  stored: StoredDest | null;
  /** Custom mod folders must be registered so the mod library keeps tracking them. */
  trackModLibrary: boolean;
}

/** Resolve one confirmation into a directory + persistence decision. */
export const destinationForConfirm = (
  mode: DestMode,
  selectedInstanceId: string,
  instanceSubdir: string | null,
  customDir: string,
  remember: boolean,
  resourceType: OtherResourceType
): DestConfirm | null => {
  const dir = mode === "instance" ? instanceSubdir : customDir;
  if (!dir) return null;
  return {
    dir,
    stored: remember
      ? {
          kind: mode,
          id: mode === "instance" ? selectedInstanceId : undefined,
          path: dir,
        }
      : null,
    trackModLibrary:
      mode === "custom" && resourceType === OtherResourceType.Mod,
  };
};
