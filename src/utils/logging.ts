import { debug, error, info, trace, warn } from "@tauri-apps/plugin-log";
import { isTauri } from "@/utils/env";

function formatArg(arg: any): string {
  if (arg instanceof Error) return `${arg.name}: ${arg.message}\n${arg.stack}`;
  if (typeof arg === "object") return JSON.stringify(arg);
  return String(arg);
}

// Outside the Tauri shell (e.g. plain-browser preview of `next dev`) the
// log plugin has no `invoke` backend; fall back to console so logging
// never becomes the source of unhandled rejections.
function routeLog(
  tauriFn: (message: string) => Promise<void>,
  consoleFn: (message?: any, ...optionalParams: any[]) => void
) {
  return async (...args: any[]) => {
    const message = args.map(formatArg).join(" ");
    if (!isTauri()) {
      consoleFn(message);
      return;
    }
    await tauriFn(message);
  };
}

export const logger = {
  info: routeLog(info, console.info),
  warn: routeLog(warn, console.warn),
  error: routeLog(error, console.error),
  debug: routeLog(debug, console.debug),
  trace: routeLog(trace, console.trace),
};

export function setupLogger() {
  if (typeof window !== "undefined" && !(window as any).log) {
    (window as any).logger = logger;
  }
}
