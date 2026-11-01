import { Box, Flex, HStack, Icon, Kbd, Text, VStack } from "@chakra-ui/react";
import { useRouter } from "next/router";
import React from "react";
import { useTranslation } from "react-i18next";
import { IconType } from "react-icons";
import {
  LuHouse,
  LuMessagesSquare,
  LuNewspaper,
  LuSearch,
} from "react-icons/lu";
import NavMenu, { MenuItem } from "@/components/common/nav-menu";
import { useLauncherConfig } from "@/contexts/config";
import { useSharedModals } from "@/contexts/shared-modal";

interface DiscoverMenuItemConfig {
  key: string;
  icon: IconType;
  route?: string;
  onClick?: () => void;
}

const DiscoverLayout: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();
  const { t } = useTranslation();
  const { openSharedModal } = useSharedModals();
  const { config } = useLauncherConfig();

  const handleSearch = () => {
    openSharedModal("spotlight-search");
  };

  const discoverDomainList: DiscoverMenuItemConfig[][] = [
    [
      { key: "search", icon: LuSearch, onClick: handleSearch },
      {
        key: "home",
        icon: LuHouse,
        route: "/discover/home",
      },
    ],
    [
      {
        key: "minecraft-news",
        icon: LuNewspaper,
        route: "/discover/minecraft-news",
      },
      {
        key: "community-news",
        icon: LuMessagesSquare,
        route: "/discover/community-news",
      },
    ],
  ];

  const createMenuItems = (
    items: DiscoverMenuItemConfig[]
  ): Array<MenuItem & { route?: string; onClick?: () => void }> => {
    return items.map((item) => ({
      label: (
        <HStack spacing={2} overflow="hidden">
          <Icon as={item.icon} />
          <Text fontSize="sm" className="ellipsis-text">
            {t(`DiscoverLayout.discoverDomainList.${item.key}`)}
          </Text>
          {item.key === "search" && config.basicInfo.osType && (
            <HStack spacing={0.5} ml="auto">
              <Kbd>
                {t(
                  `Enums.${config.basicInfo.osType === "macos" ? "metaKey" : "ctrlKey"}Short.${
                    config.basicInfo.osType
                  }`
                )}
              </Kbd>
              <Kbd>F</Kbd>
            </HStack>
          )}
        </HStack>
      ),
      value: item.route || item.key,
      route: item.route,
      onClick: item.onClick,
      tooltip: t(`DiscoverLayout.discoverDomainList.${item.key}`),
      dataFrogTarget:
        item.key === "search"
          ? "discover-search"
          : item.key === "home"
            ? "discover-home"
            : item.key === "minecraft-news"
              ? "discover-minecraft-news"
              : item.key === "community-news"
                ? "discover-community-news"
                : undefined,
    }));
  };

  const handleMenuClick = (value: any, item: any) => {
    if (item.onClick) {
      item.onClick();
    } else if (item.route) {
      router.push(item.route);
    }
  };

  const menuItems = discoverDomainList.flatMap((group) => {
    const items = createMenuItems(group);
    return items.map((item, idx) => ({
      ...item,
      originalItem: group[idx],
    }));
  });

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
          selectedKeys={[router.asPath]}
          onClick={(value) => {
            const item = menuItems.find((i) => i.value === value);
            if (item) {
              handleMenuClick(value, item);
            }
          }}
          items={menuItems}
        />
      </Flex>

      <Box
        flex="1"
        minH={0}
        overflowY="auto"
        key={router.asPath}
        p={3.5}
        sx={{ "& *": { userSelect: "none" } }}
      >
        <VStack align="stretch" spacing={4} h="100%">
          {children}
        </VStack>
      </Box>
    </Flex>
  );
};

export default DiscoverLayout;
