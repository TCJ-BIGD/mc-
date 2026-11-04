import {
  Box,
  Flex,
  HStack,
  Icon,
  Image,
  Text,
  Tooltip,
  VStack,
  useBreakpointValue,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconType } from "react-icons";
import {
  LuArrowDownToLine,
  LuBookOpen,
  LuCircleUserRound,
  LuCompass,
  LuHouse,
  LuSettings,
  LuWrench,
} from "react-icons/lu";
import { DownloadIndicator } from "@/components/download-indicator";
import { useLauncherConfig } from "@/contexts/config";
import styles from "@/styles/side-nav.module.css";

const SideNav = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { config } = useLauncherConfig();

  const headNavStyle = config.appearance.theme.headNavStyle;
  const isNarrowLayout = useBreakpointValue({ base: true, lg: false }) ?? false;
  const isSimplified =
    headNavStyle === "simplified" ||
    (headNavStyle === "adaptive" && isNarrowLayout);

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
      { key: "home", icon: LuHouse, label: "home", path: "/launch" },
      {
        key: "accounts",
        icon: LuCircleUserRound,
        label: "accounts",
        path: "/accounts",
      },
      {
        key: "downloads",
        icon: LuArrowDownToLine,
        label: "downloads",
        path: "/downloads",
      },
      { key: "toolbox", icon: LuWrench, label: "toolbox", path: "/toolbox" },
      {
        key: "tutorial",
        icon: LuBookOpen,
        label: "tutorial",
        path: "/tutorial",
      },
      {
        key: "discover",
        icon: LuCompass,
        label: "discover",
        path: "/discover",
      },
      {
        key: "settings",
        icon: LuSettings,
        label: "settings",
        path: "/settings",
      },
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

  // The brand mark steps back one page. Home already has its own tab, so
  // pointing the logo at the launch page as well just duplicated it.
  const handleBrandClick = () => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/launch");
    }
  };

  return (
    <Box
      as="nav"
      className={`${styles.nav} ${isAnimating ? "animated-card animate" : ""}`}
      data-simplified={isSimplified}
      // the mascot centres itself on this element (see grass-mascot.tsx)
      data-sdcl-nav
      aria-label={t("HeadNavBar.navList.home")}
    >
      {/* Window drag handle. The window is frameless, so the top of the rail is
          the natural place to grab it — but the drag region must stay on this
          thin strip (plus the brand row below), never on the whole rail: Tauri
          starts `start_dragging` on mousedown with no movement threshold, so a
          full-surface region turned every stray press on empty nav space into a
          window move, which un-maximises the window and looks like the page
          shrinking away from under the cursor. `cursor: grab` is the only
          affordance we need; it never covers a control. */}
      <Box
        data-tauri-drag-region
        position="absolute"
        top={0}
        left={0}
        right={0}
        h="12px"
        zIndex={1}
        cursor="grab"
      />
      {/* Reserve the bottom zone the frog mascot occupies: its fixed box is
          250px tall pinned 26px from the bottom (see grass-mascot.tsx), so the
          nav list scrolls above it instead of sliding under the frog on short
          windows. */}
      <Flex direction="column" h="100%" w="100%" px={3} pt={6} pb="276px">
        <Flex
          className={styles.brand}
          align="center"
          justify={isSimplified ? "center" : "flex-start"}
          px={isSimplified ? 0 : 2}
          mb={4}
          data-tauri-drag-region
          cursor="grab"
        >
          <HStack
            spacing={2.5}
            as="button"
            type="button"
            onClick={handleBrandClick}
            cursor="pointer"
            role="tab"
            aria-label={t("HeadNavBar.goBack")}
            title={t("HeadNavBar.goBack")}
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

        <VStack
          as="div"
          role="tablist"
          align="stretch"
          spacing={1}
          flex="1 1 0"
          minH="0"
          overflowY="auto"
          sx={{ scrollbarWidth: "thin" }}
        >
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
                  // the mascot's tongue aims for these ids (see frog-agent/agent.ts)
                  data-frog-target={item.key}
                >
                  <HStack
                    id={`head-navbar-tab-${item.key}`}
                    spacing={2.5}
                    justify={isSimplified ? "center" : "flex-start"}
                    w="100%"
                  >
                    <Icon as={item.icon} boxSize={5} flexShrink={0} />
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

        {/* The download bubble is a free-floating overlay that portals itself
            onto <body> — it is mounted here only so it shares the shell's
            lifetime, not because it belongs to the rail. */}
        <DownloadIndicator />
      </Flex>
    </Box>
  );
};

export default SideNav;
