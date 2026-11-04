import {
  Box,
  Button,
  Flex,
  HStack,
  Heading,
  Switch,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuCheck, LuLayoutGrid, LuPlus, LuRotateCcw } from "react-icons/lu";
import AdvancedCard from "@/components/common/advanced-card";
import HomeButtonGroup from "@/components/home-button-group";
import NewsBulletin from "@/components/news-bulletin";
import DraggablePanel, {
  PANEL_OFFSET_PREFIX,
  PANEL_SCALE_PREFIX,
} from "@/components/special/draggable-panel";
import McToolsArt from "@/components/special/mc-tools-art";
import SkinShowcase from "@/components/special/skin-showcase";
import { useGlobalData } from "@/contexts/global-data";
import { ModLoaderStatus } from "@/models/instance/misc";
import styles from "@/styles/launch-hero.module.css";
import { isTauri } from "@/utils/env";
import { ACCOUNTS_INSTANCES_BASE } from "@/utils/route";

/** legacy storage (pre-refactor): absolute coordinates — no longer readable */
const LEGACY_PREFIX = "sdcl.launch.layout.";
/** whether the optional "snap to grid" placement aid is enabled */
const GRID_SNAP_KEY = "sdcl.launch.gridSnap";

const collectKeys = (prefix: string): string[] => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    return keys;
  } catch {
    return [];
  }
};

const tagStyle = {
  bg: "rgba(7, 15, 34, 0.66)",
  color: "#DBEAFE",
  border: "1px solid",
  borderColor: "rgba(96, 165, 250, 0.35)",
  borderRadius: "4px",
  fontSize: "xs",
};

const LaunchHero = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { selectedInstance } = useGlobalData();
  // Toggling edit mode never moves anything — it only grants the permission to
  // drag. Every block keeps its natural position until the user drags it.
  const [editing, setEditing] = useState(false);
  // bumped by "reset layout" so each panel re-reads storage and rests at zero
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  // true once at least one panel has been moved (controls the reset button)
  const [customized, setCustomized] = useState(false);
  // "snap to grid" placement aid — off by default, kept as a per-user preference
  const [gridSnap, setGridSnap] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GRID_SNAP_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleGridSnap = (next: boolean) => {
    setGridSnap(next);
    try {
      localStorage.setItem(GRID_SNAP_KEY, next ? "1" : "0");
    } catch {
      /* ignore storage failures */
    }
  };

  // Pre-refactor layouts stored absolute coordinates. They cannot be read as
  // offsets, so purge them once rather than leave stale data behind.
  useEffect(() => {
    collectKeys(LEGACY_PREFIX).forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    });
  }, []);

  useEffect(() => {
    setCustomized(
      collectKeys(PANEL_OFFSET_PREFIX).length > 0 ||
        collectKeys(PANEL_SCALE_PREFIX).length > 0
    );
  }, [layoutEpoch, editing]);

  // "Reset" restores the whole customization: every offset AND every per-panel
  // zoom goes back to its natural state.
  const resetLayout = () => {
    [
      ...collectKeys(PANEL_OFFSET_PREFIX),
      ...collectKeys(PANEL_SCALE_PREFIX),
    ].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    });
    setCustomized(false);
    setLayoutEpoch((e) => e + 1);
  };

  const modLoader = selectedInstance?.modLoader;
  const isLoaderInstalled =
    !!modLoader &&
    modLoader.status === ModLoaderStatus.Installed &&
    !!modLoader.loaderType;

  // The heading block (title + version tags / no-instance CTA).
  const headingContent = (
    <VStack align="flex-start" spacing={2} w="100%">
      <Text className={styles.eyebrow}>SDCL</Text>
      <Heading size="lg" noOfLines={2} className={styles.title}>
        {selectedInstance
          ? selectedInstance.name
          : t("LaunchPage.Text.noSelectedGame")}
      </Heading>

      {selectedInstance ? (
        <HStack spacing={2} flexWrap="wrap">
          <Tag {...tagStyle}>{selectedInstance.version}</Tag>
          {isLoaderInstalled && (
            <Tag {...tagStyle}>
              {`${modLoader.loaderType}${modLoader.version ? ` ${modLoader.version}` : ""}`}
            </Tag>
          )}
        </HStack>
      ) : (
        <>
          <Text className={styles.subtitle} maxW="44ch">
            {t("LaunchPage.Text.noSelectedGameHint")}
          </Text>
          <Button
            leftIcon={<LuPlus />}
            size="sm"
            className={styles.cta}
            onClick={() => router.push(`${ACCOUNTS_INSTANCES_BASE}/add-import`)}
          >
            {t("LaunchPage.button.addInstance")}
          </Button>
        </>
      )}
    </VStack>
  );

  return (
    <AdvancedCard level="back" className={styles.hero}>
      <Box className={styles.art} aria-hidden />
      <Box className={styles.artScrim} aria-hidden />
      {/* Frameless-window drag strip. The launch page is full-bleed artwork with
          no topInset (main-layout skips the normal drag strip for /launch), so
          we add one here to let the user drag the window by the top edge. It
          stops short of the right edge to leave the native min/max/close
          buttons clickable, and sits above the artwork but below the layout
          controls. */}
      {isTauri() && <Box className={styles.dragStrip} data-tauri-drag-region />}
      <McToolsArt />

      {/* One and only layout, used both while browsing and while editing.
          Each block is a DraggablePanel whose saved value is an offset from
          this natural position. A transform never re-flows siblings, so
          "customize" shows handles in place instead of re-arranging the page. */}
      <Flex
        direction="column"
        justify="space-between"
        h="100%"
        p={6}
        position="relative"
        zIndex={2}
        pointerEvents="none"
        className={editing && gridSnap ? styles.gridMode : undefined}
      >
        <VStack align="flex-start" spacing={3} w="100%">
          <DraggablePanel
            id="bulletin"
            className={styles.topBlock}
            editable={editing}
            gridSnap={gridSnap}
            resetKey={layoutEpoch}
          >
            <NewsBulletin />
          </DraggablePanel>

          <DraggablePanel
            id="heading"
            className={styles.topBlock}
            editable={editing}
            gridSnap={gridSnap}
            resetKey={layoutEpoch}
          >
            {headingContent}
          </DraggablePanel>
        </VStack>

        <Flex
          justify="space-between"
          align="flex-end"
          w="100%"
          gap={6}
          pointerEvents="auto"
        >
          <Box flexShrink={0}>
            <DraggablePanel
              id="skin"
              editable={editing}
              gridSnap={gridSnap}
              resetKey={layoutEpoch}
            >
              <SkinShowcase />
            </DraggablePanel>
          </Box>

          <DraggablePanel
            id="launch"
            editable={editing}
            gridSnap={gridSnap}
            resetKey={layoutEpoch}
          >
            <HomeButtonGroup />
          </DraggablePanel>
        </Flex>
      </Flex>

      {/* layout-editing controls, top-right corner */}
      <Box className={styles.layoutCtrls}>
        {editing ? (
          <>
            <HStack
              as="label"
              spacing={1.5}
              className={styles.gridToggle}
              cursor="pointer"
            >
              <Text fontSize="xs" className={styles.gridLabel}>
                {t("LaunchPage.button.gridSnap")}
              </Text>
              <Switch
                size="sm"
                colorScheme="blue"
                isChecked={gridSnap}
                onChange={(e) => toggleGridSnap(e.target.checked)}
              />
            </HStack>
            <Button
              size="xs"
              variant="ghost"
              className={styles.resetBtn}
              leftIcon={<LuRotateCcw />}
              onClick={resetLayout}
            >
              {t("LaunchPage.button.resetLayout")}
            </Button>
            <Button
              size="xs"
              colorScheme="blue"
              className={styles.doneBtn}
              leftIcon={<LuCheck />}
              onClick={() => setEditing(false)}
            >
              {t("LaunchPage.button.doneEditing")}
            </Button>
          </>
        ) : (
          <>
            {customized && (
              <Button
                size="xs"
                variant="ghost"
                className={styles.resetBtn}
                leftIcon={<LuRotateCcw />}
                onClick={resetLayout}
              >
                {t("LaunchPage.button.resetLayout")}
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              className={styles.customizeBtn}
              leftIcon={<LuLayoutGrid />}
              onClick={() => setEditing(true)}
            >
              {t("LaunchPage.button.customizeLayout")}
            </Button>
          </>
        )}
      </Box>
    </AdvancedCard>
  );
};

export default LaunchHero;
