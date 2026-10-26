import {
  Box,
  Button,
  Flex,
  Grid,
  GridItem,
  Heading,
  HStack,
  Icon,
  IconButton,
  Text,
  Tooltip,
  VStack,
  useDisclosure,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import router from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuCirclePlus,
  LuGrid2X2,
  LuHouse,
  LuImport,
  LuLayoutGrid,
  LuLayoutList,
  LuLink2Off,
  LuPlus,
  LuServer,
  LuServerOff,
  LuUsersRound,
} from "react-icons/lu";
import NavMenu from "@/components/common/nav-menu";
import { Section } from "@/components/common/section";
import SegmentedControl from "@/components/common/segmented";
import AddPlayerModal from "@/components/modals/add-player-modal";
import ImportAccountInfoModal from "@/components/modals/import-account-info-modal";
import PlayersView from "@/components/players-view";
import WorldsView, { AggregatedWorld } from "@/components/worlds-view";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { useSharedModals } from "@/contexts/shared-modal";
import { useToast } from "@/contexts/toast";
import { PlayerType } from "@/enums/account";
import { AuthServer, Player } from "@/models/account";
import { AccountService } from "@/services/account";
import { InstanceService } from "@/services/instance";

const AccountsPage = () => {
  const { t } = useTranslation();
  const { config, update } = useLauncherConfig();
  const toast = useToast();
  const primaryColor = config.appearance.theme.primaryColor;
  const selectedViewType = config.states.accountsPage.viewType;
  const { openSharedModal, closeSharedModal, openGenericConfirmDialog } =
    useSharedModals();

  const { getPlayerList, getAuthServerList, selectedPlayer, getInstanceList } =
    useGlobalData();

  const [selectedPlayerType, setSelectedPlayerType] = useState<string>("all");
  const [playerList, setPlayerList] = useState<Player[]>([]);
  const [authServerList, setAuthServerList] = useState<AuthServer[]>([]);

  const [accountView, setAccountView] = useState<"players" | "worlds">(
    "players"
  );
  const [selectedWorldInstance, setSelectedWorldInstance] =
    useState<string>("all");
  const [worlds, setWorlds] = useState<AggregatedWorld[]>([]);

  const {
    isOpen: isAddPlayerModalOpen,
    onOpen: onAddPlayerModalOpen,
    onClose: onAddPlayerModalClose,
  } = useDisclosure();

  const {
    isOpen: isImportAccountInfoModalOpen,
    onOpen: onImportAccountInfoModalOpen,
    onClose: onImportAccountInfoModalClose,
  } = useDisclosure();

  useEffect(() => {
    setPlayerList(getPlayerList() || []);
  }, [getPlayerList]);

  useEffect(() => {
    setAuthServerList(getAuthServerList() || []);
  }, [getAuthServerList]);

  useEffect(() => {
    const { add } = router.query;
    if (add) {
      onAddPlayerModalOpen();
      router.replace("/accounts", undefined, { shallow: true });
    }
  }, [onAddPlayerModalOpen]);

  const instanceList = getInstanceList() || [];

  // Aggregate world saves from all local instances.
  useEffect(() => {
    let cancelled = false;
    const list = getInstanceList() || [];
    if (list.length === 0) {
      setWorlds([]);
      return;
    }
    Promise.all(
      list.map(async (inst) => {
        try {
          const res = await InstanceService.retrieveWorldList(inst.id);
          if (res.status === "success") {
            return res.data.map((w) => ({
              ...w,
              instanceId: inst.id,
              instanceName: inst.name,
            }));
          }
        } catch {
          /* not a Tauri runtime or instance has no worlds */
        }
        return [];
      })
    ).then((arrays) => {
      if (!cancelled) {
        setWorlds(arrays.flat());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getInstanceList]);

  const playerTypeList = [
    {
      key: "all",
      icon: LuUsersRound,
      label: t("AccountsPage.playerTypeList.all"),
    },
    { key: "offline", icon: LuLink2Off, label: t("Enums.playerTypes.offline") },
    {
      key: "microsoft",
      icon: LuGrid2X2,
      label: t("Enums.playerTypes.microsoft"),
    },
    ...authServerList.map((server) => ({
      key: server.authUrl,
      icon: LuServer,
      label: server.name,
    })),
  ];

  const viewTypeList = [
    {
      key: "grid",
      icon: LuLayoutGrid,
      tooltip: t("AccountsPage.viewTypeList.grid"),
    },
    {
      key: "list",
      icon: LuLayoutList,
      tooltip: t("AccountsPage.viewTypeList.list"),
    },
  ];

  const bottomNavMenuItems = [
    {
      icon: LuImport,
      key: "importFromOtherLaunchers",
      onClick: onImportAccountInfoModalOpen,
    },
    {
      icon: LuCirclePlus,
      key: "add3rdPartyServer",
      onClick: () => openSharedModal("add-auth-server", {}),
    },
  ];

  const filterPlayersByType = (type: string) => {
    if (type === "all") {
      return playerList;
    } else if (type === "offline") {
      return playerList.filter(
        (player) => player.playerType === PlayerType.Offline
      );
    } else if (type === "microsoft") {
      return playerList.filter(
        (player) => player.playerType === PlayerType.Microsoft
      );
    } else {
      return playerList.filter(
        (player) =>
          player.playerType === PlayerType.ThirdParty &&
          authServerList.find((server) => server.authUrl === type)?.authUrl ===
            player.authServer?.authUrl
      );
    }
  };

  const handleDeleteAuthServer = () => {
    let servers = authServerList.filter(
      (server) => server.authUrl === selectedPlayerType
    );
    if (servers.length > 0) {
      AccountService.deleteAuthServer(servers[0].authUrl).then((response) => {
        if (response.status === "success") {
          getAuthServerList(true);
          getPlayerList(true);
          // redirect the selected player type to "all" to avoid display error
          setSelectedPlayerType("all");
          toast({
            title: response.message,
            status: "success",
          });
        } else {
          toast({
            title: response.message,
            description: response.details,
            status: "error",
          });
        }
      });
    }
    closeSharedModal("generic-confirm");
  };

  const worldInstanceNavItems = [
    {
      label: (
        <Text fontSize="sm" className="ellipsis-text">
          {t("AccountsPage.worlds.instanceAll")}
        </Text>
      ),
      value: "all",
      tooltip: t("AccountsPage.worlds.instanceAll"),
    },
    ...instanceList.map((inst) => ({
      label: (
        <HStack spacing={2} overflow="hidden">
          <Text fontSize="sm" className="ellipsis-text">
            {inst.name}
          </Text>
        </HStack>
      ),
      value: inst.id,
      tooltip: inst.name,
    })),
  ];

  const filteredWorlds =
    selectedWorldInstance === "all"
      ? worlds
      : worlds.filter((w) => w.instanceId === selectedWorldInstance);

  const worldSectionTitle =
    selectedWorldInstance === "all"
      ? t("AccountsPage.worlds.instanceAll")
      : instanceList.find((i) => i.id === selectedWorldInstance)?.name;

  return (
    <Flex direction="column" h="100%" minH={0}>
      <Flex align="center" justify="space-between" mb={4} flexWrap="wrap" gap={2}>
        <Heading size="sm" fontWeight="bold">
          {t("AccountsPage.title")}
        </Heading>
        <SegmentedControl
          size="sm"
          colorScheme="blue"
          items={[
            { label: t("AccountsPage.view.players"), value: "players" },
            { label: t("AccountsPage.view.worlds"), value: "worlds" },
          ]}
          selected={accountView}
          onSelectItem={(value) => setAccountView(value as "players" | "worlds")}
        />
      </Flex>

      <Grid templateColumns="1fr 3fr" gap={4} flex="1" minH={0}>
        <GridItem className="content-full-y">
          {accountView === "players" ? (
            <VStack align="stretch" h="100%">
              <Box flex="1" overflowY="auto">
                <NavMenu
                  selectedKeys={[selectedPlayerType]}
                  onClick={(value) => {
                    setSelectedPlayerType(value);
                  }}
                  items={playerTypeList.map((item) => ({
                    label: (
                      <HStack spacing={2} overflow="hidden">
                        <Icon as={item.icon} />
                        <Text fontSize="sm" className="ellipsis-text">
                          {item.label}
                        </Text>
                      </HStack>
                    ),
                    value: item.key,
                    tooltip: item.label,
                  }))}
                />
              </Box>
              <NavMenu
                mt="auto"
                items={bottomNavMenuItems.map((item) => ({
                  label: (
                    <HStack spacing={2} overflow="hidden">
                      <Icon as={item.icon} />
                      <Text fontSize="sm" className="ellipsis-text">
                        {t(`AccountsPage.button.${item.key}`)}
                      </Text>
                    </HStack>
                  ),
                  value: item.key,
                  tooltip: t(`AccountsPage.button.${item.key}`),
                }))}
                onClick={(value) => {
                  const item = bottomNavMenuItems.find((i) => i.key === value);
                  item?.onClick();
                }}
              />
            </VStack>
          ) : (
            <VStack align="stretch" h="100%">
              <Box flex="1" overflowY="auto">
                <NavMenu
                  selectedKeys={[selectedWorldInstance]}
                  onClick={(value) => setSelectedWorldInstance(value)}
                  items={worldInstanceNavItems}
                />
              </Box>
            </VStack>
          )}
        </GridItem>
        <GridItem className="content-full-y">
          {accountView === "players" ? (
            <Section
              display="flex"
              flexDirection="column"
              height="100%"
              title={
                playerTypeList.find((item) => item.key === selectedPlayerType)
                  ?.label
              }
              description={
                !["all", "offline", "microsoft"].includes(selectedPlayerType)
                  ? selectedPlayerType
                  : undefined
              }
              headExtra={
                <HStack spacing={2} alignItems="flex-start">
                  {!["all", "offline", "microsoft"].includes(
                    selectedPlayerType
                  ) && (
                    <Tooltip label={t("AccountsPage.button.sourceHomepage")}>
                      <IconButton
                        aria-label="home"
                        size="xs"
                        fontSize="sm"
                        variant="ghost"
                        icon={<LuHouse />}
                        onClick={() => {
                          const homepageUrl = authServerList.find(
                            (server) => server.authUrl === selectedPlayerType
                          )?.homepageUrl;
                          if (homepageUrl) {
                            openUrl(homepageUrl);
                          }
                        }}
                      />
                    </Tooltip>
                  )}
                  {!["all", "offline", "microsoft"].includes(
                    selectedPlayerType
                  ) && (
                    <Tooltip label={t("AccountsPage.button.deleteServer")}>
                      <IconButton
                        aria-label="deleteServer"
                        size="xs"
                        fontSize="sm"
                        colorScheme="red"
                        variant="ghost"
                        icon={<LuServerOff />}
                        onClick={() => {
                          openGenericConfirmDialog({
                            title: t(
                              "DeleteAuthServerAlertDialog.dialog.title"
                            ),
                            body: t(
                              "DeleteAuthServerAlertDialog.dialog.content",
                              {
                                name: authServerList.find(
                                  (server) =>
                                    server.authUrl === selectedPlayerType
                                )?.name,
                              }
                            ),
                            btnOK: t("General.delete"),
                            isAlert: true,
                            onOKCallback: handleDeleteAuthServer,
                            showSuppressBtn: true,
                            suppressKey: "deleteAuthServerAlert",
                          });
                        }}
                      />
                    </Tooltip>
                  )}
                  <SegmentedControl
                    selected={selectedViewType}
                    onSelectItem={(s) => {
                      update("states.accountsPage.viewType", s as string);
                    }}
                    size="2xs"
                    ml={1}
                    items={viewTypeList.map((item) => ({
                      ...item,
                      value: item.key,
                      label: <Icon as={item.icon} />,
                    }))}
                    withTooltip
                  />
                  <Button
                    leftIcon={<LuPlus />}
                    size="xs"
                    colorScheme={primaryColor}
                    onClick={onAddPlayerModalOpen}
                  >
                    {t("AccountsPage.button.addPlayer")}
                  </Button>
                </HStack>
              }
            >
              <Box overflow="auto" flexGrow={1} rounded="md">
                <PlayersView
                  selectedPlayer={selectedPlayer}
                  players={filterPlayersByType(selectedPlayerType)}
                  viewType={selectedViewType}
                />
              </Box>
            </Section>
          ) : (
            <Section
              display="flex"
              flexDirection="column"
              height="100%"
              title={worldSectionTitle}
              headExtra={
                <SegmentedControl
                  selected={selectedViewType}
                  onSelectItem={(s) => {
                    update("states.accountsPage.viewType", s as string);
                  }}
                  size="2xs"
                  items={viewTypeList.map((item) => ({
                    ...item,
                    value: item.key,
                    label: <Icon as={item.icon} />,
                  }))}
                  withTooltip
                />
              }
            >
              <Box overflow="auto" flexGrow={1} rounded="md">
                <WorldsView
                  worlds={filteredWorlds}
                  viewType={selectedViewType}
                />
              </Box>
            </Section>
          )}
        </GridItem>
      </Grid>
      <AddPlayerModal
        isOpen={isAddPlayerModalOpen}
        onClose={onAddPlayerModalClose}
        initialPlayerType={
          selectedPlayerType === "all" || selectedPlayerType === "offline"
            ? PlayerType.Offline
            : selectedPlayerType === "microsoft"
              ? PlayerType.Microsoft
              : PlayerType.ThirdParty
        }
        initialAuthServerUrl={
          ["all", "offline", "microsoft"].includes(selectedPlayerType)
            ? ""
            : selectedPlayerType
        }
      />
      <ImportAccountInfoModal
        isOpen={isImportAccountInfoModalOpen}
        onClose={onImportAccountInfoModalClose}
        currAuthServers={authServerList}
        currPlayers={playerList}
      />
    </Flex>
  );
};

export default AccountsPage;
