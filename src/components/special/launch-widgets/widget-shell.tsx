import { Box, HStack, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import styles from "@/styles/launch-widgets.module.css";

interface WidgetShellProps {
  /** small caps label above the content; omit for a chrome-free card (clock) */
  title?: string;
  icon?: ReactNode;
  /** fixed card width, so a row of widgets keeps an even rhythm */
  width: number;
  children: ReactNode;
}

/**
 * Visual frame shared by every launch widget. Keeps the glass treatment in one
 * place so a new widget only has to bring its content, not its CSS.
 */
const WidgetShell: React.FC<WidgetShellProps> = ({
  title,
  icon,
  width,
  children,
}) => (
  <Box className={styles.widget} style={{ width }}>
    {title && (
      <HStack className={styles.head} spacing={1.5}>
        {icon && <Box className={styles.headIcon}>{icon}</Box>}
        <Text className={styles.title}>{title}</Text>
      </HStack>
    )}
    {children}
  </Box>
);

export default WidgetShell;
