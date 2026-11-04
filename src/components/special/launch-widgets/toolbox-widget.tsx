import { Box, Text } from "@chakra-ui/react";
import { appDataDir, appLogDir, join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import { useRouter } from "next/router";
import { useTranslation } from "react-i18next";
import {
  LuDownload,
  LuFolderOpen,
  LuHardDrive,
  LuScrollText,
  LuWrench,
} from "react-icons/lu";
import { useGlobalData } from "@/contexts/global-data";
import { useToast } from "@/contexts/toast";
import styles from "@/styles/launch-widgets.module.css";
import { isTauri } from "@/utils/env";
import WidgetShell from "./widget-shell";

/**
 * Everyday chores that otherwise need two or three pages: the instance folder,
 * the launcher logs, the running downloads and the launcher data root.
 * Every action is local (no page reload), so they're safe to expose here.
 */
const ToolboxWidget = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { selectedInstance } = useGlobalData();
  const toast = useToast();
  const inTauri = isTauri();

  const guarded = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      toast({
        title: t("LaunchPage.widget.toolbox.failed"),
        description: String(error),
        status: "error",
      });
    }
  };

  const actions = [
    {
      key: "gameDir",
      icon: <LuFolderOpen />,
      // no instance selected yet → nothing to reveal
      disabled: !inTauri || !selectedInstance?.versionPath,
      run: () => openPath(selectedInstance?.versionPath ?? ""),
    },
    {
      key: "logDir",
      icon: <LuScrollText />,
      disabled: !inTauri,
      run: async () => openPath(await join(await appLogDir(), "launcher")),
    },
    {
      key: "downloads",
      icon: <LuDownload />,
      // plain navigation works in the browser preview too
      disabled: false,
      run: async () => router.push("/downloads"),
    },
    {
      key: "dataDir",
      icon: <LuHardDrive />,
      disabled: !inTauri,
      run: async () => openPath(await appDataDir()),
    },
  ];

  return (
    <WidgetShell
      title={t("LaunchPage.widget.names.toolbox")}
      icon={<LuWrench />}
      width={184}
    >
      <Box className={styles.grid}>
        {actions.map(({ key, icon, disabled, run }) => {
          const label = t(`LaunchPage.widget.toolbox.items.${key}`);
          return (
            <button
              key={key}
              type="button"
              className={styles.tile}
              title={label}
              disabled={disabled}
              onClick={() => guarded(run)}
            >
              <Box className={styles.tileIcon}>{icon}</Box>
              <Text className={styles.tileLabel}>{label}</Text>
            </button>
          );
        })}
      </Box>
    </WidgetShell>
  );
};

export default ToolboxWidget;
