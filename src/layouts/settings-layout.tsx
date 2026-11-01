import { Badge, Box, Flex, HStack, Icon, Text, VStack } from "@chakra-ui/react";
import { useRouter } from "next/router";
import React from "react";
import { useTranslation } from "react-i18next";
import { IconType } from "react-icons";
import {
  LuBlocks,
  LuCloudDownload,
  LuCode,
  LuCoffee,
  LuGamepad2,
  LuGrid2X2Plus,
  LuInfo,
  LuPalette,
  LuSettings,
} from "react-icons/lu";
import NavMenu from "@/components/common/nav-menu";
import { useLauncherConfig } from "@/contexts/config";
import { isDev } from "@/utils/env";

interface SettingsLayoutProps {
  children: React.ReactNode;
}

const SettingsLayout: React.FC<SettingsLayoutProps> = ({ children }) => {
  const router = useRouter();
  const { t } = useTranslation();
  const { config, newerVersion } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const settingsDomainList: { key: string; icon: IconType }[][] = [
    [
      { key: "global-game", icon: LuGamepad2 },
      { key: "java", icon: LuCoffee },
    ],
    [
      { key: "general", icon: LuSettings },
      { key: "appearance", icon: LuPalette },
      { key: "download", icon: LuCloudDownload },
      { key: "mascot", icon: LuBlocks },
      { key: "extension", icon: LuGrid2X2Plus },
      { key: "about", icon: LuInfo },
      ...(isDev ? [{ key: "dev", icon: LuCode }] : []),
    ],
  ];

  const settingsPaths = settingsDomainList
    .flat()
    .map((item) => `/settings/${item.key}`);
  const selectedKey =
    settingsPaths.find((path) => router.pathname.startsWith(path)) || "";

  return (
    <Flex direction="column" h="100%" minH={0} gap={3}>
      {/* secondary nav pinned to the top of the page board */}
      <Flex
        className="sdcl-page-nav"
        align="center"
        flexShrink={0}
        minW={0}
        overflow="hidden"
      >
        <NavMenu
          orientation="horizontal"
          selectedKeys={[selectedKey]}
          onClick={(value) => {
            router.push(value);
          }}
          items={settingsDomainList.flat().map((item) => ({
            label: (
              <HStack spacing={2} overflow="hidden">
                <Icon as={item.icon} />
                <Text fontSize="sm" className="ellipsis-text">
                  {t(`SettingsLayout.settingsDomainList.${item.key}`)}
                </Text>
                {item.key === "about" && newerVersion.version && (
                  <Badge colorScheme={primaryColor} ml="auto">
                    {t("General.new")}
                  </Badge>
                )}
              </HStack>
            ),
            value: `/settings/${item.key}`,
            tooltip: t(`SettingsLayout.settingsDomainList.${item.key}`),
            // the mascot's tongue aims at these ids (see frog-agent/agent.ts)
            dataFrogTarget: item.key,
          }))}
        />
      </Flex>

      <Box
        flex="1"
        minH={0}
        overflowY="auto"
        key={router.asPath}
        // the page sheet already provides the outer gutter — without this the
        // section headings sit 14px right of the tab rail
        px={0}
        pt={3.5}
        pb={3.5}
        sx={{ "& *": { userSelect: "none" } }}
      >
        <VStack align="stretch" spacing={4}>
          {children}
        </VStack>
      </Box>
    </Flex>
  );
};

export default SettingsLayout;
