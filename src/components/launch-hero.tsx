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
import { useTranslation } from "react-i18next";
import { LuPlus } from "react-icons/lu";
import AdvancedCard from "@/components/common/advanced-card";
import HomeButtonGroup from "@/components/home-button-group";
import NewsBulletin from "@/components/news-bulletin";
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
      <Flex
        direction="column"
        justify="space-between"
        h="100%"
        p={6}
        position="relative"
        zIndex={2}
        /* 内容层整体可穿透指针事件，让下方漂浮的 MC 工具可被抓取拖动；
           仅真正可交互的控件（底部按钮组、无实例 CTA、快讯条目）重新打开 */
        pointerEvents="none"
      >
        {/* 顶部：新闻快报 + 标题 + 实例信息 */}
        <VStack align="flex-start" spacing={3} w="100%">
          <NewsBulletin />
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
                  pointerEvents="auto"
                  onClick={() =>
                    router.push(`${ACCOUNTS_INSTANCES_BASE}/add-import`)
                  }
                >
                  {t("LaunchPage.button.addInstance")}
                </Button>
              </>
            )}
          </VStack>
        </VStack>

        {/* 底部：左=人物展示，右=启动按钮组 */}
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
    </AdvancedCard>
  );
};

export default LaunchHero;
