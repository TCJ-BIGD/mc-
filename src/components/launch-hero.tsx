import {
  Box,
  Button,
  Checkbox,
  Flex,
  HStack,
  Heading,
  Popover,
  PopoverBody,
  PopoverContent,
  PopoverTrigger,
  Switch,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuCheck,
  LuKeyboard,
  LuLayoutGrid,
  LuPlus,
  LuRotateCcw,
  LuShapes,
} from "react-icons/lu";
import AdvancedCard from "@/components/common/advanced-card";
import HomeButtonGroup from "@/components/home-button-group";
import NewsBulletin from "@/components/news-bulletin";
import DraggablePanel, {
  PANEL_OFFSET_PREFIX,
  PANEL_SCALE_PREFIX,
} from "@/components/special/draggable-panel";
import {
  DEFAULT_LAUNCH_WIDGETS,
  LAUNCH_WIDGET_IDS,
  type LaunchWidgetId,
  renderLaunchWidget,
} from "@/components/special/launch-widgets";
import McToolsArt from "@/components/special/mc-tools-art";
import SkinShowcase from "@/components/special/skin-showcase";
import { useGlobalData } from "@/contexts/global-data";
import { ModLoaderStatus } from "@/models/instance/misc";
import styles from "@/styles/launch-hero.module.css";
import widgetStyles from "@/styles/launch-widgets.module.css";
import { isTauri } from "@/utils/env";
import { ACCOUNTS_INSTANCES_BASE } from "@/utils/route";

/** legacy storage (pre-refactor): absolute coordinates — no longer readable */
const LEGACY_PREFIX = "sdcl.launch.layout.";
/** whether the optional "snap to grid" placement aid is enabled */
const GRID_SNAP_KEY = "sdcl.launch.gridSnap";
/** which optional widgets are pinned to the hero (JSON array of ids) */
const WIDGETS_KEY = "sdcl.launch.widgets";

/**
 * Fixed vertical slots, in paint order. Every widget always owns a slot even
 * when it is switched off (see `.slotHidden`), so the column's height never
 * changes and toggling the checklist cannot re-flow the others — a centred
 * column used to lift every existing card by half a card each time one was
 * added. The clock sits in the MIDDLE: the two other cards are the same
 * height, so the middle slot's centre coincides with the rail's centre, which
 * is exactly where a lone clock used to sit. Fresh profiles therefore keep the
 * clock vertically centred with zero visual jump.
 */
const WIDGET_SLOT_ORDER: readonly LaunchWidgetId[] = [
  "settings",
  "clock",
  "toolbox",
];

/**
 * Read the pinned-widget list. A missing key means "never customized" → ship
 * the defaults; an empty array is a real choice and must stay empty.
 * Unknown ids (widget removed in a later build) are dropped silently.
 */
const readWidgets = (): LaunchWidgetId[] => {
  try {
    const raw = localStorage.getItem(WIDGETS_KEY);
    if (raw === null) return [...DEFAULT_LAUNCH_WIDGETS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_LAUNCH_WIDGETS];
    // filter the catalogue (not the input) so the rail order stays stable
    return LAUNCH_WIDGET_IDS.filter((id) => parsed.includes(id));
  } catch {
    return [...DEFAULT_LAUNCH_WIDGETS];
  }
};

const persistWidgets = (next: LaunchWidgetId[]) => {
  try {
    localStorage.setItem(WIDGETS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage failures */
  }
};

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

/** shortcut rows listed in the edit bar's help popover */
const SHORTCUT_KEYS = ["move", "zoom", "resize", "reset"] as const;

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

  // Optional widgets pinned to the hero. Seeded with the defaults so the
  // statically exported HTML and the first client render agree; storage is
  // consulted right after mount (see the effect below).
  const [widgets, setWidgets] = useState<LaunchWidgetId[]>([
    ...DEFAULT_LAUNCH_WIDGETS,
  ]);
  // Nothing is drawn until the saved list has been read, otherwise a user who
  // turned every widget off would briefly see the default clock again.
  const [widgetsReady, setWidgetsReady] = useState(false);

  useEffect(() => {
    setWidgets(readWidgets());
    setWidgetsReady(true);
  }, []);

  const toggleWidget = (id: LaunchWidgetId, enabled: boolean) => {
    setWidgets((prev) => {
      // always emit in catalogue order so toggling one card never shuffles the
      // others around on the rail
      const next = LAUNCH_WIDGET_IDS.filter((widgetId) =>
        widgetId === id ? enabled : prev.includes(widgetId)
      );
      persistWidgets(next);
      return next;
    });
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

      {/* Optional widgets. The rail spans the whole hero so each card can be
          dragged anywhere. ALL slots are always mounted: switched-off ones stay
          invisible but keep their height, so enabling a widget never moves the
          others (see WIDGET_SLOT_ORDER). */}
      {widgetsReady && widgets.length > 0 && (
        <Box className={widgetStyles.rail}>
          {WIDGET_SLOT_ORDER.map((id) => (
            <DraggablePanel
              key={id}
              id={`widget-${id}`}
              editable={editing}
              gridSnap={gridSnap}
              resetKey={layoutEpoch}
              className={
                widgets.includes(id) ? undefined : widgetStyles.slotHidden
              }
            >
              {renderLaunchWidget(id)}
            </DraggablePanel>
          ))}
        </Box>
      )}

      {/* layout-editing controls, top-right corner */}
      <Box className={styles.layoutCtrls}>
        {editing ? (
          <>
            <Popover placement="bottom-end" isLazy>
              <PopoverTrigger>
                <Button
                  size="xs"
                  variant="ghost"
                  className={`${styles.widgetBtn} ${styles.hintBtn}`}
                  aria-label={t("LaunchPage.shortcuts.title")}
                  title={t("LaunchPage.shortcuts.title")}
                >
                  <LuKeyboard />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                w="212px"
                className={widgetStyles.widgetMenu}
                _focus={{ outline: "none" }}
              >
                <PopoverBody p={2.5}>
                  <VStack align="stretch" spacing={2}>
                    <Text className={widgetStyles.menuHint}>
                      {t("LaunchPage.shortcuts.title")}
                    </Text>
                    {SHORTCUT_KEYS.map((key) => (
                      <HStack key={key} spacing={2} align="flex-start">
                        <Box
                          flexShrink={0}
                          w="4px"
                          h="4px"
                          mt="7px"
                          borderRadius="full"
                          bg="rgba(96, 165, 250, 0.8)"
                        />
                        <Text fontSize="xs" color="#cbd5e1" lineHeight="1.5">
                          {t(`LaunchPage.shortcuts.${key}`)}
                        </Text>
                      </HStack>
                    ))}
                  </VStack>
                </PopoverBody>
              </PopoverContent>
            </Popover>
            <Popover placement="bottom-end" isLazy>
              <PopoverTrigger>
                <Button
                  size="xs"
                  variant="ghost"
                  className={styles.widgetBtn}
                  leftIcon={<LuShapes />}
                >
                  {t("LaunchPage.widget.manage")}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                w="184px"
                className={widgetStyles.widgetMenu}
                _focus={{ outline: "none" }}
              >
                <PopoverBody p={2.5}>
                  <VStack align="stretch" spacing={1.5}>
                    <Text className={widgetStyles.menuHint}>
                      {t("LaunchPage.widget.hint")}
                    </Text>
                    {LAUNCH_WIDGET_IDS.map((id) => (
                      <Checkbox
                        key={id}
                        size="sm"
                        colorScheme="blue"
                        color="#dbeafe"
                        isChecked={widgets.includes(id)}
                        onChange={(e) => toggleWidget(id, e.target.checked)}
                      >
                        {t(`LaunchPage.widget.names.${id}`)}
                      </Checkbox>
                    ))}
                  </VStack>
                </PopoverBody>
              </PopoverContent>
            </Popover>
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
