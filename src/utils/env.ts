export const isDev = process.env.NODE_ENV === "development";

export const isProd = process.env.NODE_ENV === "production";

/**
 * True when running inside the Tauri webview (desktop shell).
 * The plain-browser preview (e.g. `next dev` opened in a normal browser)
 * has no `__TAURI_INTERNALS__`, so Tauri APIs must degrade gracefully.
 */
export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const checkFrontendCompatibility = () => {
  const checkList = [
    {
      label: "backdrop-filter-blur",
      check: () =>
        CSS.supports("backdrop-filter", "blur(1px)") ||
        CSS.supports("-webkit-backdrop-filter", "blur(1px)"),
      // NOTE: on Linux, gtk webkit does not support backdrop-filter rendering.
      // Seems like it's dead :( https://gitlab.gnome.org/GNOME/gtk/-/issues/3231
    },
  ];

  const failedChecks = checkList
    .filter((capability) => !capability.check())
    .map((capability) => capability.label);

  const allPassed = failedChecks.length === 0;

  return { allPassed, failedChecks };
};

export const parseModernWindowsVersion = (version: string): string => {
  // Windows 10: version starts with 10.0 and build < 21996
  // Windows 11: version starts with 10.0 and build >= 21996
  const match = version.match(/^10\.0\.(\d+)/);
  if (match) {
    const build = parseInt(match[1], 10);
    return `${build >= 21996 ? "11" : "10"} (${version})`;
  }
  return version;
};
