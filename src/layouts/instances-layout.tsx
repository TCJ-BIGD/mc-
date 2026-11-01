import {
  Box,
  Button,
  Center,
  CircularProgress,
  CircularProgressLabel,
  Grid,
  GridItem,
  HStack,
  Icon,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FaPause, FaPlay, FaStar } from "react-icons/fa6";
import { GoDotFill } from "react-icons/go";
import {
  LuBox,
  LuBoxes,
  LuCirclePlus,
  LuFolder,
  LuPlay,
  LuSettings,
} from "react-icons/lu";
import NavMenu from "@/components/common/nav-menu";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { useSharedModals } from "@/contexts/shared-modal";
import { parseTaskGroup, useTaskContext } from "@/contexts/task";
import { ChakraColorEnums } from "@/enums/misc";
import { GTaskEventStatusEnums, TaskGroupDesc } from "@/models/task";
import { getGameDirName } from "@/utils/instance";
import { getInstancesBasePath } from "@/utils/route";

interface InstancesLayoutProps {
  children: React.ReactNode;
}

const InstancesLayout: React.FC<InstancesLayoutProps> = ({ children }) => {
  const router = useRouter();
  const { t } = useTranslation();
  // 同一套布局被 /instances 与 /accounts/instances 两棵树共用
  const base = getInstancesBasePath();
  const { getInstanceList } = useGlobalData();
  const instanceList = useMemo(
    () => getInstanceList() || [],
    [getInstanceList]
  );
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;
  const navBarType = config.general.functionality.instancesNavType;
  const showNavBar = navBarType !== "hidden";

  const { openSharedModal } = useSharedModals();

  // the instance the details page is showing, if any — the launch button only
  // makes sense there (it needs a concrete instance to start)
  const { id } = router.query;
  const detailInstanceId = Array.isArray(id)
    ? id[0]
    : typeof id === "string"
      ? id
      : undefined;

  const { tasks } = useTaskContext();

  const installTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (t.status === GTaskEventStatusEnums.Cancelled) return false;
      const parsed = parseTaskGroup(t.taskGroup);
      return (
        parsed.name === "game-client" || parsed.name === "game-client-w-java"
      );
    });
  }, [tasks]);

  const instanceItems: {
    value: string;
    icon: React.ReactNode;
    label: string;
    rightElement?: React.ReactNode;
  }[] = useMemo(
    () => [
      {
        value: `${base}/list`,
        icon: <Icon as={LuBoxes} />,
        label: t("AllInstancesPage.title"),
      },
      ...(navBarType === "instance"
        ? installTasks
            .filter(
              (t) =>
                t.status === GTaskEventStatusEnums.Started ||
                t.status === GTaskEventStatusEnums.Stopped
            )
            .map((t) => {
              const parsed = parseTaskGroup(t.taskGroup);
              const name =
                parsed.params.param || parsed.params.param1 || t.taskGroup;
              return {
                value: "/downloads",
                icon: <Icon as={LuBox} />,
                label: name,
                rightElement: <InstanceDownloadIndicator task={t} />,
              };
            })
        : []),
      ...(navBarType === "instance"
        ? instanceList.map((item) => ({
            // group by instance
            value: item.id,
            icon: <Icon as={item.starred ? FaStar : LuBox} />,
            label: item.name,
          }))
        : navBarType === "tag"
          ? ChakraColorEnums.map((color) => ({
              // group by color tag
              value: `${base}/list?tag=${encodeURIComponent(color)}`,
              icon: <Icon as={GoDotFill} color={`${color}.500`} />,
              label: t(`Enums.chakraColors.${color}`),
            }))
          : config.localGameDirectories.map((item) => ({
              value: `${base}/list?dir=${encodeURIComponent(item.name)}`,
              icon: <Icon as={LuFolder} />,
              label: getGameDirName(item),
            }))),
    ],

    [
      base,
      config.localGameDirectories,
      instanceList,
      installTasks,
      navBarType,
      t,
    ]
  );

  const bottomNavMenuItems = [
    {
      icon: LuCirclePlus,
      label: t("AllInstancesPage.button.addAndImport"),
      value: `${base}/add-import`,
    },
    {
      icon: LuSettings,
      label: t("SettingsLayout.settingsDomainList.global-game"),
      value: "/settings/global-game",
    },
  ];

  // Truncate to the ID, excluding subpage routes
  const isInstanceDetailsPage = (path: string) =>
    path.startsWith(`${base}/details/`);

  // 详情页路径形如 `<base>/details/[id]/<tab>`，取 [id] 之后的那一段作为页签
  const currentTabSegment = useMemo(() => {
    const segs = router.pathname.split("/");
    const index = segs.indexOf("[id]");
    return index >= 0 ? segs[index + 1] : undefined;
  }, [router.pathname]);

  const selectedKey = useMemo(() => {
    const { id } = router.query;
    if (typeof id === "string" && id) {
      return decodeURIComponent(id);
    }
    return router.asPath;
  }, [router.asPath, router.query]);

  return (
    <Grid templateColumns={showNavBar ? "1fr 3fr" : "3fr"} gap={4} h="100%">
      {showNavBar && (
        <GridItem className="content-full-y">
          <VStack align="stretch" h="100%" spacing={4}>
            <Box flex="1" overflowY="auto">
              <NavMenu
                className="sdcl-side-nav"
                selectedKeys={[selectedKey]}
                onClick={(value) => {
                  const detailsRoute = {
                    pathname: `${base}/details/[id]`,
                    query: { id: value },
                  };
                  if (
                    isInstanceDetailsPage(router.asPath) &&
                    typeof value === "string" &&
                    !value.startsWith(`${base}/`)
                  ) {
                    // Across instances, keep the current detail tab (preserves the first child segment only, e.g. "settings", rather than a deeper nested path like "settings/advanced")
                    router.push({
                      pathname:
                        router.pathname === `${base}/details/[id]`
                          ? `${base}/details/[id]`
                          : `${base}/details/[id]/${currentTabSegment ?? "overview"}`,
                      query: { id: value },
                    });
                  } else {
                    router.push(
                      typeof value === "string" && value.startsWith(`${base}/`)
                        ? value
                        : detailsRoute
                    );
                  }
                }}
                items={instanceItems.map((item) => ({
                  label: (
                    <HStack spacing={2} overflow="hidden" w="100%">
                      {item.icon}
                      <Text fontSize="sm" className="ellipsis-text" flex="1">
                        {item.label}
                      </Text>
                      {item.rightElement && (
                        <Box flexShrink={0}>{item.rightElement}</Box>
                      )}
                    </HStack>
                  ),
                  value: item.value,
                  tooltip: item.label,
                  dataFrogTarget:
                    item.value === `${base}/list`
                      ? "instances-list"
                      : undefined,
                }))}
              />
            </Box>
            <NavMenu
              className="sdcl-side-nav"
              mt="auto"
              items={bottomNavMenuItems.map((item) => ({
                label: (
                  <HStack spacing={2} overflow="hidden">
                    <Icon as={item.icon} />
                    <Text fontSize="sm" className="ellipsis-text">
                      {item.label}
                    </Text>
                  </HStack>
                ),
                value: item.value,
                tooltip: item.label,
                dataFrogTarget:
                  item.value === `${base}/add-import`
                    ? "instances-add"
                    : undefined,
              }))}
              selectedKeys={[router.asPath]}
              onClick={(value) => router.push(value)}
            />
            {detailInstanceId && (
              <Button
                leftIcon={<Icon as={LuPlay} boxSize={3.5} />}
                w="full"
                h={9}
                flexShrink={0}
                size="sm"
                colorScheme={primaryColor}
                data-frog-target="instance-launch"
                onClick={() =>
                  openSharedModal("launch", { instanceId: detailInstanceId })
                }
              >
                <Text fontSize="sm">
                  {t("InstanceDetailsLayout.button.launch")}
                </Text>
              </Button>
            )}
          </VStack>
        </GridItem>
      )}
      <GridItem className="content-full-y">{children}</GridItem>
    </Grid>
  );
};

const InstanceDownloadIndicator: React.FC<{ task: TaskGroupDesc }> = ({
  task,
}) => {
  const { handleStopProgressiveTaskGroup, handleResumeProgressiveTaskGroup } =
    useTaskContext();
  const isStarted = task.status === GTaskEventStatusEnums.Started;

  return (
    <Box
      onClick={(e) => {
        e.stopPropagation();
        if (isStarted) handleStopProgressiveTaskGroup(task.taskGroup);
        else handleResumeProgressiveTaskGroup(task.taskGroup);
      }}
      cursor="pointer"
      borderRadius="full"
      display="flex"
      alignItems="center"
    >
      <CircularProgress
        size="20px"
        value={task.progress ?? 0}
        thickness={8}
        trackColor="transparent"
      >
        <CircularProgressLabel>
          <Center w="100%" h="100%">
            <Icon as={isStarted ? FaPause : FaPlay} boxSize={2.5} />
          </Center>
        </CircularProgressLabel>
      </CircularProgress>
    </Box>
  );
};

export default InstancesLayout;
