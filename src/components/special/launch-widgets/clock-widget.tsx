import { Box, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuClock } from "react-icons/lu";
import styles from "@/styles/launch-widgets.module.css";
import WidgetShell from "./widget-shell";

const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);

/**
 * Date line in the launcher's own language. `lzh` (文言) is a valid BCP-47 tag
 * that Intl may not know, and an unknown tag throws a RangeError — fall back to
 * the runtime locale rather than losing the whole widget.
 */
const formatDate = (date: Date, lang: string): string => {
  try {
    return new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
      weekday: "short",
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
};

/**
 * Local clock. The page is statically exported, so a value rendered at build
 * time would never match the visitor's own clock (React hydration mismatch) —
 * hence the `null` start state and the mount-time effect.
 */
const ClockWidget = () => {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <WidgetShell
      title={t("LaunchPage.widget.names.clock")}
      icon={<LuClock />}
      width={158}
    >
      <Box className={styles.clockRow}>
        <Text className={styles.clockTime}>
          {now ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "--:--"}
        </Text>
        <Text className={styles.clockSec}>
          {now ? pad(now.getSeconds()) : "--"}
        </Text>
      </Box>
      {/* non-breaking space reserves the line height before mount */}
      <Text className={styles.clockDate}>
        {now ? formatDate(now, i18n.language) : "\u00a0"}
      </Text>
    </WidgetShell>
  );
};

export default ClockWidget;
