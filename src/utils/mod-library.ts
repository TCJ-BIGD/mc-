import { downloadDir, join } from "@tauri-apps/api/path";
import { readDir } from "@tauri-apps/plugin-fs";
import { ModLoaderType } from "@/enums/instance";
import { LocalModInfo } from "@/models/instance/misc";

/** Folders the crate watches for downloaded mods, persisted across sessions. */
const MOD_LIBRARY_FOLDERS_KEY = "sdcl.modLibraryFolders";

/** File extensions that count as a Minecraft mod in a loose download folder. */
const MOD_FILE_EXTENSIONS = [".jar", ".litemod"];

/**
 * Return the list of folders the crate should scan for downloaded mods.
 * Always includes the system Downloads folder (the default mod download
 * location, and where pre-existing downloads live), plus any custom folders
 * the user has downloaded mods into.
 */
export async function getModLibraryFolders(): Promise<string[]> {
  let base = "";
  try {
    base = await downloadDir();
  } catch {
    base = "";
  }
  let extra: string[] = [];
  try {
    const raw = localStorage.getItem(MOD_LIBRARY_FOLDERS_KEY);
    if (raw) extra = JSON.parse(raw) as string[];
  } catch {
    extra = [];
  }
  const set = new Set<string>();
  if (base) set.add(base);
  extra.filter(Boolean).forEach((f) => set.add(f));
  return Array.from(set);
}

/** Record a folder so the crate keeps tracking mods downloaded into it. */
export function addModLibraryFolder(dir: string): void {
  if (!dir) return;
  try {
    const raw = localStorage.getItem(MOD_LIBRARY_FOLDERS_KEY);
    const arr: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (!arr.includes(dir)) {
      arr.push(dir);
      localStorage.setItem(MOD_LIBRARY_FOLDERS_KEY, JSON.stringify(arr));
    }
  } catch {
    /* localStorage may be unavailable in private mode */
  }
}

/**
 * Split a mod file name into a human-readable name and a version string.
 * e.g. `iris-fabric-1.11.7+mc26.3.jar` -> { name: "iris-fabric", version: "1.11.7+mc26.3" }
 */
export function parseModFileName(fileName: string): {
  name: string;
  version: string;
} {
  const base = fileName.replace(/\.(jar|litemod|zip|disabled)$/i, "");
  const m = base.match(/[-_ ]v?(\d+(?:\.\d+){1,3}(?:[-+][\w.]+)?)$/i);
  if (m && m.index !== undefined) {
    const version = m[1];
    const name = base.slice(0, m.index).replace(/[-_ ]+$/, "");
    return { name: name || base, version };
  }
  return { name: base, version: "" };
}

/**
 * List mod files directly inside a folder and build minimal `LocalModInfo`
 * objects. Folders that cannot be read (missing / no permission) yield [].
 */
export async function scanFolderForMods(
  folder: string
): Promise<LocalModInfo[]> {
  try {
    const entries = await readDir(folder);
    const mods: LocalModInfo[] = [];
    for (const entry of entries) {
      if (!entry.isFile) continue;
      const lower = entry.name.toLowerCase();
      if (!MOD_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))) continue;
      const { name, version } = parseModFileName(entry.name);
      const filePath = await join(folder, entry.name);
      mods.push({
        iconSrc: "",
        enabled: true,
        modId: filePath,
        name: name || entry.name,
        translatedName: undefined,
        version,
        loaderType: ModLoaderType.Unknown,
        fileName: entry.name,
        filePath,
        relativePath: entry.name,
        description: undefined,
        translatedDescription: undefined,
        potentialIncompatibility: false,
      });
    }
    return mods;
  } catch {
    return [];
  }
}
