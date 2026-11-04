/**
 * Ids of the optional widgets that can be pinned onto the launch hero.
 *
 * They are deliberately separate from the four fixed blocks (news ticker,
 * heading, skin card, launch buttons): those are always on screen, while these
 * are opt-in and remembered per user in localStorage.
 */
export type LaunchWidgetId = "clock" | "settings" | "toolbox";

/** catalogue order — also the order of the checklist in edit mode */
export const LAUNCH_WIDGET_IDS: readonly LaunchWidgetId[] = [
  "clock",
  "settings",
  "toolbox",
];

/**
 * What a fresh profile gets. Only the clock is on by default: the hero is
 * already dense at the default window size, so the rest stay one click away
 * instead of crowding the very first launch.
 */
export const DEFAULT_LAUNCH_WIDGETS: readonly LaunchWidgetId[] = ["clock"];

export const isLaunchWidgetId = (value: unknown): value is LaunchWidgetId =>
  typeof value === "string" &&
  (LAUNCH_WIDGET_IDS as readonly string[]).includes(value);
