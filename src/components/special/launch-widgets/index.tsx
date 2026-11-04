import type { FC } from "react";
import ClockWidget from "./clock-widget";
import SettingsWidget from "./settings-widget";
import ToolboxWidget from "./toolbox-widget";
import type { LaunchWidgetId } from "./types";

export {
  DEFAULT_LAUNCH_WIDGETS,
  LAUNCH_WIDGET_IDS,
  isLaunchWidgetId,
  type LaunchWidgetId,
} from "./types";

/** single source of truth: id → component, used by the hero's widget rail */
const WIDGET_COMPONENTS: Record<LaunchWidgetId, FC> = {
  clock: ClockWidget,
  settings: SettingsWidget,
  toolbox: ToolboxWidget,
};

export const renderLaunchWidget = (id: LaunchWidgetId) => {
  const Component = WIDGET_COMPONENTS[id];
  return <Component key={id} />;
};
