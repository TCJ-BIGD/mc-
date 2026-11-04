import { Box, Text } from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useTranslation } from "react-i18next";
import { LuDownload, LuInfo, LuPalette, LuSettings } from "react-icons/lu";
import styles from "@/styles/launch-widgets.module.css";
import WidgetShell from "./widget-shell";

/** keys line up with `SettingsLayout.settingsDomainList` and the real routes */
const ENTRIES = [
  { key: "general", icon: <LuSettings />, path: "/settings/general" },
  { key: "appearance", icon: <LuPalette />, path: "/settings/appearance" },
  { key: "download", icon: <LuDownload />, path: "/settings/download" },
  { key: "about", icon: <LuInfo />, path: "/settings/about" },
] as const;

/** Shortcut grid into the settings pages people actually revisit. */
const SettingsWidget = () => {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <WidgetShell
      title={t("HeadNavBar.navList.settings")}
      icon={<LuSettings />}
      width={184}
    >
      <Box className={styles.grid}>
        {ENTRIES.map(({ key, icon, path }) => (
          <button
            key={key}
            type="button"
            className={styles.tile}
            title={t(`SettingsLayout.settingsDomainList.${key}`)}
            onClick={() => router.push(path)}
          >
            <Box className={styles.tileIcon}>{icon}</Box>
            <Text className={styles.tileLabel}>
              {t(`SettingsLayout.settingsDomainList.${key}`)}
            </Text>
          </button>
        ))}
      </Box>
    </WidgetShell>
  );
};

export default SettingsWidget;
