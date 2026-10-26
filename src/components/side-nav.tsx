import {
  Box,
  Flex,
  HStack,
  Icon,
  Image,
  Text,
  Tooltip,
  useBreakpointValue,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useMemo, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { IconType } from "react-icons";
import {
  LuArrowDownToLine,
  LuCircleUserRound,
  LuCompass,
  LuSettings,
} from "react-icons/lu";
import { DownloadIndicator } from "@/components/download-indicator";
import { useLauncherConfig } from "@/contexts/config";
import { useTaskContext } from "@/contexts/task";
import styles from "@/styles/side-nav.module.css";

const SideNav = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const { tasks } = useTaskContext();

  const headNavStyle = config.appearance.theme.headNavStyle;
  const isNarrowLayout = useBreakpointValue({ base: true, lg: false }) ?? false;
  const isSimplified =
    headNavStyle === "simplified" ||
    (headNavStyle === "adaptive" && isNarrowLayout);
  const isDownloadIndicatorShown = tasks.length > 0;

  const [isAnimating, setIsAnimating] = useState(false);

  const navList = useMemo<
    Array<{
      key: string;
      icon: IconType;
      label: string;
      path?: string;
      query?: Record<string, string>;
      onClick?: () => void;
    }>
  >(
    () => [
      {
        key: "downloads",
        icon: LuArrowDownToLine,
        label: "downloads",
        path: "/downloads",
      },
      { key: "settings", icon: LuSettings, label: "settings", path: "/settings" },
      {
        key: "accounts",
        icon: LuCircleUserRound,
        label: "accounts",
        path: "/accounts",
      },
      { key: "discover", icon: LuCompass, label: "discover", path: "/discover" },
    ],
    []
  );

  useEffect(() => {
    setIsAnimating(true);
    const timer = setTimeout(() => setIsAnimating(false), 600);
    return () => clearTimeout(timer);
  }, [isSimplified]);

  // pick the most specific route so /discover/resource wins over /discover
  const selectedIndex = navList.reduce(
    (best, item, index) =>
      item.path &&
      router.pathname.startsWith(item.path) &&
      (best < 0 || item.path.length > (navList[best].path?.length ?? 0))
        ? index
        : best,
    -1
  );

  const handleTabChange = (index: number) => {
    const target = navList[index];
    if (!target) return;
    if (target.onClick) {
      target.onClick();
    } else if (target.path) {
      if (target.query) {
        router.push({ pathname: target.path, query: target.query });
      } else {
        router.push(target.path);
      }
    }
  };

  return (
    <Box
      as="nav"
      className={`${styles.nav} ${isAnimating ? "animated-card animate" : ""}`}
      data-simplified={isSimplified}
      aria-label={t("HeadNavBar.navList.home")}
    >
      <Flex direction="column" h="100%" w="100%" px={3} py={3}>
        <Flex
          className={styles.brand}
          align="center"
          justify={isSimplified ? "center" : "flex-start"}
          px={isSimplified ? 0 : 2}
          mb={4}
        >
          <HStack
            spacing={2.5}
            as="button"
            type="button"
            onClick={() => router.push("/launch")}
            cursor="pointer"
            role="tab"
            aria-label={t("HeadNavBar.navList.home")}
            title={t("HeadNavBar.navList.home")}
          >
            <Image
              src="/images/icons/Logo_sdcl.svg"
              alt="SDCL"
              boxSize={isSimplified ? "22px" : "26px"}
              borderRadius="4px"
            />
            {!isSimplified && (
              <Text className={styles.brandText} fontSize="sm">
                SDCL
              </Text>
            )}
          </HStack>
        </Flex>

        <VStack as="div" role="tablist" align="stretch" spacing={1}>
          {navList.map((item, index) => {
            const isSelected = selectedIndex === index;
            return (
              <Tooltip
                key={item.key}
                label={t(`HeadNavBar.navList.${item.label}`)}
                placement="right"
                isDisabled={!isSimplified || isSelected}
              >
                <Box
                  as="button"
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleTabChange(index)}
                  color={isSelected ? "white" : undefined}
                  className={styles.tabButton}
                >
                  <HStack
                    id={`head-navbar-tab-${item.key}`}
                    spacing={2.5}
                    justify={isSimplified ? "center" : "flex-start"}
                    w="100%"
                  >
                    <Icon as={item.icon} boxSize={4} flexShrink={0} />
                    {!isSimplified && (
                      <Text
                        fontSize="sm"
                        lineHeight="1"
                        noOfLines={1}
                        fontWeight={isSelected ? "600" : "normal"}
                      >
                        {t(`HeadNavBar.navList.${item.label}`)}
                      </Text>
                    )}
                  </HStack>
                </Box>
              </Tooltip>
            );
          })}
        </VStack>

        {isDownloadIndicatorShown && (
          <Flex mt="auto" pt={3} justify="center">
            <DownloadIndicator />
          </Flex>
        )}
      </Flex>
    </Box>
  );
};

export default SideNav;
