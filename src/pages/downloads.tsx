import {
  Badge,
  Box,
  Collapse,
  Flex,
  HStack,
  Icon,
  IconButton,
  Progress,
  Text,
  Tooltip,
  VStack,
} from "@chakra-ui/react";
import { downloadDir, join } from "@tauri-apps/api/path";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useRouter } from "next/router";
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconType } from "react-icons";
import {
  LuBoxes,
  LuChevronDown,
  LuChevronRight,
  LuChevronUp,
  LuClock,
  LuGamepad2,
  LuHaze,
  LuPackage,
  LuPause,
  LuPlay,
  LuPuzzle,
  LuRotateCcw,
  LuSettings,
  LuSquareLibrary,
  LuTrash2,
} from "react-icons/lu";
import { CommonIconButton } from "@/components/common/common-icon-button";
import Empty from "@/components/common/empty";
import NavMenu from "@/components/common/nav-menu";
import { OptionItem, OptionItemGroup } from "@/components/common/option-item";
import GameVersionBrowser from "@/components/game-version-browser";
import { gameTypesToIcon } from "@/components/modals/create-instance-modal";
import ResourceDownloader from "@/components/resource-downloader";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { parseTaskGroup, useTaskContext } from "@/contexts/task";
import { useToast } from "@/contexts/toast";
import { OtherResourceType } from "@/enums/resource";
import { InstanceSummary } from "@/models/instance/misc";
import {
  GameClientResourceInfo,
  defaultModLoaderResourceInfo,
} from "@/models/resource";
import {
  GTaskEventStatusEnums,
  TaskDesc,
  TaskDescStatusEnums,
  TaskGroupDesc,
} from "@/models/task";
import { InstanceService } from "@/services/instance";
import { ResourceService } from "@/services/resource";
import cardStyles from "@/styles/card.module.css";
import { formatTimeInterval } from "@/utils/datetime";
import { formatByteSize } from "@/utils/string";

type DownloadTab =
  | "game"
  | "mod"
  | "resourcepack"
  | "shader"
  | "datapack"
  | "modpack";

// every tab except "game" is a resource type handled by ResourceDownloader
const RESOURCE_TAB_TYPES: Record<string, OtherResourceType> = {
  mod: OtherResourceType.Mod,
  resourcepack: OtherResourceType.ResourcePack,
  shader: OtherResourceType.ShaderPack,
  datapack: OtherResourceType.DataPack,
  modpack: OtherResourceType.ModPack,
};

const DOWNLOAD_TABS: { value: DownloadTab; icon: IconType }[] = [
  { value: "game", icon: LuGamepad2 },
  { value: "mod", icon: LuSquareLibrary },
  { value: "resourcepack", icon: LuPackage },
  { value: "shader", icon: LuHaze },
  { value: "datapack", icon: LuPuzzle },
  { value: "modpack", icon: LuBoxes },
];

const isDownloadTab = (value: unknown): value is DownloadTab =>
  typeof value === "string" &&
  DOWNLOAD_TABS.some((item) => item.value === value);

const DownloadTasksView = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const {
    tasks,
    handleScheduleProgressiveTaskGroup,
    handleDeleteProgressiveTaskGroup,
    handleStopProgressiveTaskGroup,
    handleResumeProgressiveTaskGroup,
    handleClearHistoryTaskGroups,
  } = useTaskContext();

  // Accordion state: which groups the user has explicitly expanded. Defaults
  // to collapsed, so the panel shows only the group title (e.g. "游戏客户端
  // 1.21.4") without listing every individual asset filename.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // drawer state: the whole task panel lives at the bottom of the page
  const [drawerOpen, setDrawerOpen] = useState(false);
  const didAutoOpen = useRef(false);

  const taskGroupList = useMemo<[TaskGroupDesc, boolean][]>(
    () =>
      tasks.map(
        (task) =>
          [task, expandedGroups.has(task.taskGroup)] as [TaskGroupDesc, boolean]
      ),
    [tasks, expandedGroups]
  );

  const toggleTaskExpansion = (taskGroup: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(taskGroup)) {
        next.delete(taskGroup);
      } else {
        next.add(taskGroup);
      }
      return next;
    });
  };

  const showTaskProgressInfo = (task: TaskDesc) => {
    let text = [];
    if (task.total) {
      text.push(
        `${formatByteSize(task.current)} / ${formatByteSize(task.total)}`
      );
    }
    if (task.speed) {
      text.push(`${formatByteSize(task.speed)}/s`);
    }
    return text.join(" - ");
  };

  const parseGroupTitle = (taskGroup: string) => {
    let { name, params, isRetry } = parseTaskGroup(taskGroup);

    return `${isRetry ? `${t(`DownloadTasksPage.task.retry`)} ` : ""}${t(
      `DownloadTasksPage.task.${name}`,
      params
    )}`;
  };

  const activeGroups = taskGroupList.filter(
    ([g]) =>
      g.status === GTaskEventStatusEnums.Started ||
      g.status === GTaskEventStatusEnums.Stopped
  );
  const aggregateProgress = activeGroups.length
    ? activeGroups.reduce((sum, [g]) => sum + (g.progress ?? 0), 0) /
      activeGroups.length
    : 0;
  const finishedCount = taskGroupList.reduce(
    (sum, [g]) => sum + (g.finishedCount ?? 0),
    0
  );
  const totalCount = taskGroupList.reduce(
    (sum, [g]) => sum + g.taskDescs.length,
    0
  );

  // first time something starts downloading, slide the drawer open for feedback
  useEffect(() => {
    if (!didAutoOpen.current && activeGroups.length > 0) {
      didAutoOpen.current = true;
      setDrawerOpen(true);
    }
  }, [activeGroups.length]);

  const dockPanelId = "sdcl-download-tasks-panel";

  // Esc collapses the drawer from anywhere inside it (WCAG 2.1.1: the panel
  // must be dismissible without reaching for the mouse).
  const handleDockKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && drawerOpen) {
      e.stopPropagation();
      setDrawerOpen(false);
    }
  };

  return (
    <Box
      className={cardStyles.taskDock}
      flexShrink={0}
      mt={2}
      p={0}
      boxShadow="0 6px 18px rgba(15, 23, 42, 0.06)"
      role="region"
      aria-label={t("DownloadTasksPage.title")}
      onKeyDown={handleDockKeyDown}
    >
      {drawerOpen ? (
        /* ---------- expanded: compact control row ---------- */
        <Flex
          position="relative"
          align="center"
          gap={2.5}
          px={3}
          h="28px"
          _hover={{ bg: "blackAlpha.50" }}
          userSelect="none"
        >
          {/* the row itself is one real button: it is focusable, works with
              Enter/Space, and the icon buttons above it are siblings rather
              than nested interactive elements */}
          <button
            type="button"
            className={cardStyles.dockToggle}
            aria-expanded
            aria-controls={dockPanelId}
            aria-label={t("DownloadTasksPage.title")}
            onClick={() => setDrawerOpen(false)}
          />
          <HStack spacing={1.5} flexShrink={0}>
            <Icon as={LuChevronDown} boxSize={3} className="secondary-text" />
            <Text fontSize="xs" fontWeight="semibold">
              {t("DownloadTasksPage.title")}
            </Text>
            {activeGroups.length > 0 && (
              <Badge
                colorScheme={primaryColor}
                fontSize="2xs"
                lineHeight={1}
                borderRadius="3px"
                px={1}
              >
                {activeGroups.length}
              </Badge>
            )}
          </HStack>

          <Progress
            flex="1"
            h="2px"
            value={aggregateProgress}
            colorScheme={primaryColor}
            borderRadius="sm"
            aria-label={t("DownloadTasksPage.title")}
          />

          <Text
            fontSize="2xs"
            className="secondary-text"
            whiteSpace="nowrap"
            flexShrink={0}
          >
            {taskGroupList.length === 0
              ? t("DownloadTasksPage.label.empty")
              : `${finishedCount} / ${totalCount}`}
          </Text>

          <HStack
            spacing={1}
            flexShrink={0}
            position="relative"
            zIndex={1}
            onClick={(e) => e.stopPropagation()}
          >
            <CommonIconButton
              icon={LuTrash2}
              label={t("DownloadTasksPage.button.clearHistory")}
              onClick={handleClearHistoryTaskGroups}
              isDisabled={tasks.every(
                (t) =>
                  t.status === GTaskEventStatusEnums.Started ||
                  t.status === GTaskEventStatusEnums.Stopped
              )}
              size="xs"
              fontSize="xs"
              h={19}
            />
            <CommonIconButton
              icon={LuSettings}
              label={t("DownloadTasksPage.button.settings")}
              onClick={() => {
                router.push("/settings/download");
              }}
              size="xs"
              fontSize="xs"
              h={19}
            />
          </HStack>
        </Flex>
      ) : (
        /* ---------- collapsed: slim handle, arrow appears on hover ---------- */
        <Flex
          position="relative"
          align="center"
          justify="center"
          h="28px"
          userSelect="none"
          _hover={{ bg: "blackAlpha.50" }}
          sx={{ "&:hover .dock-arrow": { opacity: 0.6 } }}
        >
          <button
            type="button"
            className={cardStyles.dockToggle}
            aria-expanded={false}
            aria-controls={dockPanelId}
            aria-label={t("DownloadTasksPage.title")}
            onClick={() => setDrawerOpen(true)}
          />
          {/* out of flow on purpose: the label keeps the exact vertical centre */}
          <Icon
            as={LuChevronUp}
            position="absolute"
            top="0px"
            left="50%"
            transform="translateX(-50%)"
            boxSize={2}
            className="dock-arrow"
            opacity={0}
            transition="opacity .16s ease"
          />
          <Text
            fontSize="xs"
            fontWeight="semibold"
            letterSpacing="0.04em"
            lineHeight={1}
          >
            {t("DownloadTasksPage.title")}
          </Text>
        </Flex>
      )}

      <Collapse in={drawerOpen} animateOpacity unmountOnExit>
        <Box
          id={dockPanelId}
          px={3}
          pb={2.5}
          pt={1}
          maxH="min(220px, 32vh)"
          overflowY="auto"
          borderTop="1px solid"
          borderColor="blackAlpha.100"
        >
          <VStack align="stretch" spacing={5}>
            {taskGroupList.length === 0 && <Empty withIcon={false} size="sm" />}
            {taskGroupList.map(([group, expanded]) => (
              <OptionItemGroup
                key={group.taskGroup}
                items={[
                  <VStack align="stretch" key={group.taskGroup}>
                    <Flex justify="space-between" alignItems="center">
                      <Text fontSize="xs-sm" fontWeight="bold">
                        {parseGroupTitle(group.taskGroup)}
                      </Text>

                      <HStack alignItems="center">
                        <Text fontSize="xs" className="secondary-text">
                          {group.finishedCount} / {group.taskDescs.length}
                        </Text>
                        {/* Both numbers come from the same group-level
                            throughput measurement: the speed that is displayed
                            is exactly the denominator of the ETA next to it. */}
                        {group.status === GTaskEventStatusEnums.Started &&
                          group.speed &&
                          group.speed > 0 && (
                            <Text
                              fontSize="xs"
                              className="secondary-text"
                              whiteSpace="nowrap"
                              display="inline-flex"
                              alignItems="center"
                            >
                              {formatByteSize(group.speed)}/s
                              {group.estimatedTime && (
                                <>
                                  <Icon as={LuClock} boxSize={3} mx={1} />
                                  {`≈ ${formatTimeInterval(
                                    group.estimatedTime.secs
                                  )}`}
                                </>
                              )}
                            </Text>
                          )}

                        {group.status === GTaskEventStatusEnums.Stopped && (
                          <Text fontSize="xs" className="secondary-text">
                            {t("DownloadTasksPage.label.paused")}
                          </Text>
                        )}

                        {group.status === GTaskEventStatusEnums.Completed && (
                          <Text fontSize="xs" className="secondary-text">
                            {t("DownloadTasksPage.label.completed")}
                          </Text>
                        )}

                        {(group.status === GTaskEventStatusEnums.Failed ||
                          group.reason) && (
                          <Text fontSize="xs" color="red.600">
                            {group.reason || t("DownloadTasksPage.label.error")}
                          </Text>
                        )}

                        {group.status === GTaskEventStatusEnums.Cancelled && (
                          <Text fontSize="xs" color="red.600">
                            {t("DownloadTasksPage.label.cancelled")}
                          </Text>
                        )}

                        {(group.status === GTaskEventStatusEnums.Stopped ||
                          group.status === GTaskEventStatusEnums.Started) && (
                          <Tooltip
                            label={t(
                              `DownloadTasksPage.button.${
                                group.status === GTaskEventStatusEnums.Started
                                  ? "pause"
                                  : "begin"
                              }`
                            )}
                          >
                            <IconButton
                              aria-label={t(
                                `DownloadTasksPage.button.${
                                  group.status === GTaskEventStatusEnums.Started
                                    ? "pause"
                                    : "begin"
                                }`
                              )}
                              icon={
                                group.status ===
                                GTaskEventStatusEnums.Started ? (
                                  <LuPause />
                                ) : (
                                  <LuPlay />
                                )
                              }
                              size="xs"
                              fontSize="sm"
                              h={21}
                              ml={1}
                              variant="ghost"
                              onClick={() => {
                                group.status === GTaskEventStatusEnums.Started
                                  ? handleStopProgressiveTaskGroup(
                                      group.taskGroup
                                    )
                                  : handleResumeProgressiveTaskGroup(
                                      group.taskGroup
                                    );
                              }}
                            />
                          </Tooltip>
                        )}

                        {(group.status === GTaskEventStatusEnums.Failed ||
                          group.status === GTaskEventStatusEnums.Cancelled) && (
                          <Tooltip label={t("DownloadTasksPage.button.retry")}>
                            <IconButton
                              aria-label={t("DownloadTasksPage.button.retry")}
                              icon={<LuRotateCcw />}
                              size="xs"
                              fontSize="sm"
                              h={21}
                              ml={1}
                              variant="ghost"
                              onClick={() =>
                                handleScheduleProgressiveTaskGroup(
                                  "retry-" +
                                    parseTaskGroup(
                                      group.taskGroup
                                    ).rawName.replace(/^retry-/, ""),
                                  group.taskDescs
                                    .filter(
                                      (t) =>
                                        t.status !==
                                        TaskDescStatusEnums.Completed
                                    )
                                    .map((t) => t.payload)
                                )
                              }
                            />
                          </Tooltip>
                        )}

                        <Tooltip label={t("DownloadTasksPage.button.delete")}>
                          <IconButton
                            aria-label={t("DownloadTasksPage.button.delete")}
                            icon={<LuTrash2 />}
                            size="xs"
                            fontSize="sm"
                            h={21}
                            variant="ghost"
                            onClick={() =>
                              handleDeleteProgressiveTaskGroup(group.taskGroup)
                            }
                          />
                        </Tooltip>

                        <IconButton
                          aria-label={t("DownloadTasksPage.button.expand")}
                          aria-expanded={expanded}
                          icon={
                            expanded ? <LuChevronDown /> : <LuChevronRight />
                          }
                          size="xs"
                          fontSize="sm"
                          h={21}
                          variant="ghost"
                          onClick={() => toggleTaskExpansion(group.taskGroup)}
                        />
                      </HStack>
                    </Flex>

                    {group.status !== GTaskEventStatusEnums.Completed &&
                      group.status !== GTaskEventStatusEnums.Cancelled && (
                        <Progress
                          size="xs"
                          value={group.progress}
                          colorScheme={primaryColor}
                          borderRadius="sm"
                          mb={1}
                          aria-label={parseGroupTitle(group.taskGroup)}
                          aria-valuetext={`${Math.round(group.progress ?? 0)}%`}
                        />
                      )}
                  </VStack>,

                  ...(expanded
                    ? group.taskDescs.map((task) => (
                        <OptionItem
                          key={`${task.taskId}-detail`}
                          title={task.payload.filename}
                          description={
                            task.status === TaskDescStatusEnums.InProgress && (
                              <Text
                                fontSize="xs"
                                className="secondary-text"
                                mt={0.5}
                              >
                                {showTaskProgressInfo(task)}
                              </Text>
                            )
                          }
                        >
                          {task.status !== TaskDescStatusEnums.Completed &&
                            task.status !== TaskDescStatusEnums.Failed &&
                            task.status !== TaskDescStatusEnums.Cancelled && (
                              <Progress
                                w={36}
                                size="xs"
                                value={task.progress}
                                colorScheme={primaryColor}
                                isIndeterminate={
                                  task.status === TaskDescStatusEnums.Waiting
                                }
                                borderRadius="sm"
                                aria-label={task.payload.filename}
                                aria-valuetext={`${Math.round(
                                  task.progress ?? 0
                                )}%`}
                              />
                            )}
                          {task.status === TaskDescStatusEnums.Failed && (
                            <Tooltip label={task.reason}>
                              <Text color="red.600" fontSize="xs">
                                {t("DownloadTasksPage.label.error")}
                              </Text>
                            </Tooltip>
                          )}
                          {task.status === TaskDescStatusEnums.Completed && (
                            <CommonIconButton
                              icon="revealFile"
                              size="xs"
                              fontSize="sm"
                              h={21}
                              onClick={() => revealItemInDir(task.payload.dest)}
                            />
                          )}
                        </OptionItem>
                      ))
                    : []),
                ]}
                maxFirstVisibleItems={6}
                enableShowAll={false}
              />
            ))}
          </VStack>
        </Box>
      </Collapse>
    </Box>
  );
};

const DownloadsPage = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { getInstanceList } = useGlobalData();
  const initialTab = isDownloadTab(router.query.tab)
    ? router.query.tab
    : ("game" as DownloadTab);
  const [tab, setTab] = useState<DownloadTab>(initialTab);

  // 从其它入口（如导入页「下载模组包/服务端」）带 ?tab= 跳回本页时，
  // 同路由仅 query 变化不会重挂载，需同步页签。
  useEffect(() => {
    const q = router.query.tab;
    if (isDownloadTab(q) && q !== tab) setTab(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.query.tab]);

  // 从实例管理（模组/资源包/光影页）的下载按钮跳过来时会带 ?instance=<id>，
  // 下载器据此把默认版本、加载器锁定到该实例。
  const [curInstance, setCurInstance] = useState<InstanceSummary>();
  const instanceQuery = router.query.instance;

  useEffect(() => {
    const instanceId = Array.isArray(instanceQuery)
      ? instanceQuery[0]
      : instanceQuery;
    if (!instanceId) {
      setCurInstance(undefined);
      return;
    }
    const instanceList = getInstanceList() || [];
    setCurInstance(instanceList.find((instance) => instance.id === instanceId));
  }, [getInstanceList, instanceQuery]);

  const handleTabChange = (value: DownloadTab) => {
    setTab(value);
    if (router.query.tab === value) return;
    router.replace(
      { pathname: router.pathname, query: { ...router.query, tab: value } },
      undefined,
      { shallow: true }
    );
  };

  const { config } = useLauncherConfig();
  const toast = useToast();

  // 直接安装：不再弹创建实例向导，用默认参数立即创建
  const [isCreating, setIsCreating] = useState(false);
  const handleSelectGameVersion = (version: GameClientResourceInfo) => {
    if (isCreating) return;
    const dir = config.localGameDirectories[0];
    if (!dir) {
      toast({
        title: t("DownloadsPage.instant.error.noGameDir"),
        status: "error",
      });
      return;
    }
    setIsCreating(true);
    InstanceService.createInstance(
      dir,
      version.id,
      "",
      gameTypesToIcon[version.gameType] || "",
      version,
      defaultModLoaderResourceInfo,
      undefined,
      undefined,
      false,
      false
    )
      .then((res) => {
        if (res.status !== "success") {
          toast({
            title: res.message,
            description: res.details,
            status: "error",
          });
        }
      })
      .finally(() => setIsCreating(false));
  };

  // 直接下载服务端：不再弹选版本弹窗，把最新服务端 jar 下到下载目录
  const handleDownloadServerDirect = async (
    version: GameClientResourceInfo
  ) => {
    const savepath = await join(
      await downloadDir(),
      `${version.id}-server.jar`
    );
    const res = await ResourceService.downloadGameServer(version, savepath);
    if (res.status !== "success") {
      toast({
        title: res.message,
        description: res.details,
        status: "error",
      });
    }
  };

  return (
    <Flex direction="column" h="100%" minH={0}>
      {/* 一级导航：游戏 / 模组 / 资源包 / 光影 / 数据包 / 模组包，居中 */}
      <Flex justify="center" mb={4} flexShrink={0}>
        <NavMenu
          orientation="horizontal"
          className="sdcl-page-nav"
          size="sm"
          items={DOWNLOAD_TABS.map((item) => ({
            value: item.value,
            dataFrogTarget: `downloads-${item.value}`,
            label: (
              <HStack spacing={1.5}>
                <Icon as={item.icon} boxSize={3.5} />
                <Text fontSize="sm">
                  {t(`DownloadsPage.tab.${item.value}`)}
                </Text>
              </HStack>
            ),
          }))}
          selectedKeys={[tab]}
          onClick={(value) => handleTabChange(value as DownloadTab)}
          itemRole="tab"
          aria-label={t("DownloadsPage.tabGroupLabel")}
        />
      </Flex>

      <Box
        flex="1"
        minH={0}
        display="flex"
        flexDirection="column"
        role="tabpanel"
        aria-label={t(`DownloadsPage.tab.${tab}`)}
      >
        {tab === "game" ? (
          <GameVersionBrowser
            onSelectVersion={handleSelectGameVersion}
            onDownloadServer={handleDownloadServerDirect}
          />
        ) : (
          <Box flex="1" minH={0}>
            <ResourceDownloader
              key={tab}
              resourceType={RESOURCE_TAB_TYPES[tab]}
              curInstance={curInstance}
              displayInModal={false}
            />
          </Box>
        )}
      </Box>

      <DownloadTasksView />
    </Flex>
  );
};

export default DownloadsPage;
