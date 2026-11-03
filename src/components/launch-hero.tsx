import {
  Box,
  Button,
  Flex,
  HStack,
  Heading,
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
import DraggablePanel from "@/components/special/draggable-panel";
import McToolsArt from "@/components/special/mc-tools-art";
import SkinShowcase from "@/components/special/skin-showcase";
import { useGlobalData } from "@/contexts/global-data";
import { ModLoaderStatus } from "@/models/instance/misc";
import styles from "@/styles/launch-hero.module.css";
import { isTauri } from "@/utils/env";
import { ACCOUNTS_INSTANCES_BASE } from "@/utils/route";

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
  // bump this to force every DraggablePanel to re-read its saved position
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  // edit mode: only when true do panels show handles and become draggable
  const [editing, setEditing] = useState(false);
  // true once at least one panel has been moved, i.e. the user has a layout of
  // their own to show — see the effect below
  const [customized, setCustomized] = useState(false);

  const layoutKeys = () => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("sdcl.launch.layout.")) keys.push(k);
      }
      return keys;
    } catch {
      /* ignore */
    }
    return [];
  };

  /* Re-read on mount and whenever the layout could have changed (a reset, or
     leaving edit mode). Until a panel is moved we keep the original responsive
     flow layout; from the first drag on, the arranged layout is the one on
     screen — editing and finished view are the same thing. */
  useEffect(() => {
    setCustomized(layoutKeys().length > 0);
  }, [layoutEpoch, editing]);

  const resetLayout = () => {
    layoutKeys().forEach((k) => {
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

  // The heading block (title + version tags / no-instance CTA), shared by both
  // the default flow layout and the editable grid layout.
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

      {editing || customized ? (
        /* ── ARRANGED LAYOUT: one absolute panel per block ──
           Editable (handles + snap) while editing; frozen but otherwise
           identical once done, so the finished page is the page that was
           arranged. */
        <Box className={styles.dragLayer} key={layoutEpoch}>
          <DraggablePanel
            id="bulletin"
            defaultPosition={{ x: 24, y: 24 }}
            width={560}
            height={40}
            editable={editing}
          >
            <NewsBulletin />
          </DraggablePanel>

          <DraggablePanel
            id="heading"
            defaultPosition={{ x: 24, y: 88 }}
            width={360}
            height={120}
            editable={editing}
          >
            {headingContent}
          </DraggablePanel>

          <DraggablePanel
            id="skin"
            defaultPosition={{ x: 24, y: 320 }}
            width={236}
            height={340}
            editable={editing}
          >
            <SkinShowcase />
          </DraggablePanel>

          <DraggablePanel
            id="launch"
            defaultPosition={{ x: 320, y: 420 }}
            width={420}
            height={76}
            editable={editing}
          >
            <HomeButtonGroup />
          </DraggablePanel>
        </Box>
      ) : (
        /* ── DEFAULT MODE: original pinned flow layout ── */
        <Flex
          direction="column"
          justify="space-between"
          h="100%"
          p={6}
          position="relative"
          zIndex={2}
          pointerEvents="none"
        >
          <VStack align="flex-start" spacing={3} w="100%">
            <NewsBulletin />
            {headingContent}
          </VStack>

          <Flex
            justify="space-between"
            align="flex-end"
            w="100%"
            gap={6}
            pointerEvents="auto"
          >
            <Box flexShrink={0}>
              <SkinShowcase />
            </Box>
            <HomeButtonGroup />
          </Flex>
        </Flex>
      )}

      {/* layout-editing controls, top-right corner */}
      <Box className={styles.layoutCtrls}>
        {editing ? (
          <>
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
