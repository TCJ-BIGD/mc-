import {
  Box,
  Button,
  HStack,
  Heading,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LuPlus, LuRotateCcw } from "react-icons/lu";
import AdvancedCard from "@/components/common/advanced-card";
import HomeButtonGroup from "@/components/home-button-group";
import NewsBulletin from "@/components/news-bulletin";
import DraggablePanel from "@/components/special/draggable-panel";
import McToolsArt from "@/components/special/mc-tools-art";
import SkinShowcase from "@/components/special/skin-showcase";
import { useGlobalData } from "@/contexts/global-data";
import { ModLoaderStatus } from "@/models/instance/misc";
import styles from "@/styles/launch-hero.module.css";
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

  const resetLayout = () => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("sdcl.launch.layout.")) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    setLayoutEpoch((e) => e + 1);
  };

  const modLoader = selectedInstance?.modLoader;
  const isLoaderInstalled =
    !!modLoader &&
    modLoader.status === ModLoaderStatus.Installed &&
    !!modLoader.loaderType;

  return (
    <AdvancedCard level="back" className={styles.hero}>
      <Box className={styles.art} aria-hidden />
      <Box className={styles.artScrim} aria-hidden />
      <McToolsArt />

      {/* Free-form layer: every block is a draggable panel that snaps to the
          hero's 44px grid. Defaults reproduce the original pinned layout.
          key={layoutEpoch} remounts all panels to drop saved offsets on reset. */}
      <Box className={styles.dragLayer} key={layoutEpoch}>
        <DraggablePanel
          id="bulletin"
          defaultPosition={{ x: 24, y: 24 }}
          width={560}
          height={40}
        >
          <NewsBulletin />
        </DraggablePanel>

        <DraggablePanel
          id="heading"
          defaultPosition={{ x: 24, y: 88 }}
          width={360}
          height={120}
        >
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
                  onClick={() =>
                    router.push(`${ACCOUNTS_INSTANCES_BASE}/add-import`)
                  }
                >
                  {t("LaunchPage.button.addInstance")}
                </Button>
              </>
            )}
          </VStack>
        </DraggablePanel>

        <DraggablePanel
          id="skin"
          defaultPosition={{ x: 24, y: 320 }}
          width={236}
          height={340}
        >
          <SkinShowcase />
        </DraggablePanel>

        <DraggablePanel
          id="launch"
          defaultPosition={{ x: 320, y: 420 }}
          width={420}
          height={76}
        >
          <HomeButtonGroup />
        </DraggablePanel>
      </Box>

      {/* reset-layout control, tucked into the top-right corner */}
      <Button
        size="xs"
        variant="ghost"
        className={styles.resetBtn}
        leftIcon={<LuRotateCcw />}
        onClick={resetLayout}
      >
        {t("LaunchPage.button.resetLayout")}
      </Button>
    </AdvancedCard>
  );
};

export default LaunchHero;
