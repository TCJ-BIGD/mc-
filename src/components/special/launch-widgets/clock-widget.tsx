import { Box, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import styles from "@/styles/launch-widgets.module.css";

const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);

/**
 * Full date line. Chinese follows the "2026年11月4日 星期三" layout; other
 * languages use Intl's long form. `lzh` (文言) is a valid BCP-47 tag Intl may
 * not know, so the Chinese branch always formats the weekday with a plain
 * zh-CN locale and the whole thing stays inside a try/catch.
 */
const formatDate = (date: Date, lang: string): string => {
  try {
    if (/^(zh|lzh)/i.test(lang)) {
      const weekday = new Intl.DateTimeFormat("zh-CN", {
        weekday: "long",
      }).format(date);
      return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日\u2003${weekday}`;
    }
    return new Intl.DateTimeFormat(lang, {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
};

/**
 * Chrome-free clock: no card, no border, no frosted blur — just crisp white
 * type sitting on the artwork. A blurred pane behind white type made the old
 * clock read as "smudged", so this one deliberately opts out of WidgetShell.
 *
 * The page is statically exported, so a value rendered at build time would
 * never match the visitor's own clock (React hydration mismatch) — hence the
 * `null` start state and the mount-time effect.
 */
const ClockWidget = () => {
  const { i18n } = useTranslation();
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Box className={styles.clockBare}>
      <Text className={styles.clockBareTime}>
        {now
          ? `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
          : "--:--:--"}
      </Text>
      {/* non-breaking space reserves the line height before mount */}
      <Text className={styles.clockBareDate}>
        {now ? formatDate(now, i18n.language) : "\u00a0"}
      </Text>
    </Box>
  );
};

export default ClockWidget;
