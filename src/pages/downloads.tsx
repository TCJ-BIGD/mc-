import {
  Box,
  Button,
  Flex,
  HStack,
  Heading,
  Icon,
  IconButton,
  Progress,
  Text,
  Tooltip,
  VStack,
  useDisclosure,
} from "@chakra-ui/react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuArrowRight,
  LuBoxes,
  LuChevronDown,
  LuChevronRight,
  LuLayers,
  LuPause,
  LuPlay,
  LuRotateCcw,
  LuServer,
  LuSettings,
  LuTrash2,
  LuX,
} from "react-icons/lu";
import Empty from "@/components/common/empty";
import { OptionItem, OptionItemGroup } from "@/components/common/option-item";
import { Section } from "@/components/common/section";
import SegmentedControl from "@/components/common/segmented";
import { CommonIconButton } from "@/components/common/common-icon-button";
import { CreateInstanceModal } from "@/components/modals/create-instance-modal";
import { DownloadGameServerModal } from "@/components/modals/download-game-server-modal";
import DownloadModpackModal from "@/components/modals/download-modpack-modal";
import ResourceDownloader from "@/components/resource-downloader";
import { useLauncherConfig } from "@/contexts/config";
import { parseTaskGroup, useTaskContext } from "@/contexts/task";
import { OtherResourceType } from "@/enums/resource";
import {
  GTaskEventStatusEnums,
  TaskDesc,
  TaskDescStatusEnums,
  TaskGroupDesc,
} from "@/models/task";
import { formatTimeInterval } from "@/utils/datetime";
import { formatByteSize } from "@/utils/string";
import cardStyles from "@/styles/card.module.css";

type DownloadTab = "game" | "mod";

const DownloadTasksView = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const {
    tasks,
    handleScheduleProgressiveTaskGroup,
    handleCancelProgressiveTaskGroup,
    handleStopProgressiveTaskGroup,
    handleResumeProgressiveTaskGroup,
    handleClearHistoryTaskGroups,
  } = useTaskContext();

  const [taskGroupList, setTaskGroupList] = useState<
    [TaskGroupDesc, boolean][]
  >([]); // boolean is used to record accordion state.

  useEffect(() => {
    setTaskGroupList((prev) => {
      return tasks.map((task) => {
        return [
          task,
          prev.find((t) => t[0].taskGroup === task.taskGroup)?.[1] ?? true,
        ] as [TaskGroupDesc, boolean];
      });
    });
  }, [tasks, setTaskGroupList]);

  const toggleTaskExpansion = (taskGroup: string) => {
    setTaskGroupList((prevGroups) =>
      prevGroups.map((group) =>
        group[0].taskGroup === taskGroup ? [group[0], !group[1]] : group
      )
    );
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

  return (
    <Section
      title={t("DownloadTasksPage.title")}
      display="flex"
      flexDirection="column"
      h="100%"
      minH={0}
      headExtra={
        <HStack>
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
            fontSize="sm"
            h={21}
          />
          <CommonIconButton
            icon={LuSettings}
            label={t("DownloadTasksPage.button.settings")}
            onClick={() => {
              router.push("/settings/download");
            }}
            size="xs"
            fontSize="sm"
            h={21}
          />
        </HStack>
      }
    >
      <Box flex="1" minH={0} overflowY="auto" pr={2}>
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
                    {group.status === GTaskEventStatusEnums.Started &&
                      group.estimatedTime && (
                        <Text fontSize="xs" className="secondary-text">
                          {formatTimeInterval(group.estimatedTime.secs)}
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
                          aria-label="pause / download"
                          icon={
                            group.status === GTaskEventStatusEnums.Started ? (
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
                              ? handleStopProgressiveTaskGroup(group.taskGroup)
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
                          aria-label="retry"
                          icon={<LuRotateCcw />}
                          size="xs"
                          fontSize="sm"
                          h={21}
                          ml={1}
                          variant="ghost"
                          onClick={() =>
                            handleScheduleProgressiveTaskGroup(
                              "retry-" +
                                parseTaskGroup(group.taskGroup).rawName.replace(
                                  /^retry-/,
                                  ""
                                ),
                              group.taskDescs
                                .filter(
                                  (t) =>
                                    t.status !== TaskDescStatusEnums.Completed
                                )
                                .map((t) => t.payload)
                            )
                          }
                        />
                      </Tooltip>
                    )}

                    {group.status !== GTaskEventStatusEnums.Cancelled &&
                      group.status !== GTaskEventStatusEnums.Completed && (
                        <Tooltip label={t("General.cancel")}>
                          <IconButton
                            aria-label="cancel"
                            icon={<LuX />}
                            size="xs"
                            fontSize="sm"
                            h={21}
                            variant="ghost"
                            onClick={() =>
                              handleCancelProgressiveTaskGroup(group.taskGroup)
                            }
                          />
                        </Tooltip>
                      )}

                    <IconButton
                      aria-label="toggle expansion"
                      icon={expanded ? <LuChevronDown /> : <LuChevronRight />}
                      size="xs"
                      fontSize="sm"
                      h={21}
                      variant="ghost"
                      onClick={() => toggleTaskExpansion(group.taskGroup)}
                    />
                  </HStack>
                </Flex>

                {group.status !== GTaskEventStatusEnums.Completed && (
                  <Progress
                    size="xs"
                    value={group.progress}
                    colorScheme={primaryColor}
                    borderRadius="sm"
                    mb={1}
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
                        task.status !== TaskDescStatusEnums.Failed && (
                          <Progress
                            w={36}
                            size="xs"
                            value={task.progress}
                            colorScheme={primaryColor}
                            isIndeterminate={
                              task.status === TaskDescStatusEnums.Waiting
                            }
                            borderRadius="sm"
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
    </Section>
  );
};

const DownloadsPage = () => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<DownloadTab>("game");

  const {
    isOpen: isCreateInstanceModalOpen,
    onOpen: onOpenCreateInstanceModal,
    onClose: onCloseCreateInstanceModal,
  } = useDisclosure();
  const {
    isOpen: isDownloadModpackModalOpen,
    onOpen: onOpenDownloadModpackModal,
    onClose: onCloseDownloadModpackModal,
  } = useDisclosure();
  const {
    isOpen: isDownloadGameServerModalOpen,
    onOpen: onOpenDownloadGameServerModal,
    onClose: onCloseDownloadGameServerModal,
  } = useDisclosure();

  const gameEntries = [
    {
      icon: LuBoxes,
      title: t("DownloadsPage.game.version.title"),
      description: t("DownloadsPage.game.version.description"),
      onClick: onOpenCreateInstanceModal,
    },
    {
      icon: LuLayers,
      title: t("DownloadsPage.game.modpack.title"),
      description: t("DownloadsPage.game.modpack.description"),
      onClick: onOpenDownloadModpackModal,
    },
    {
      icon: LuServer,
      title: t("DownloadsPage.game.server.title"),
      description: t("DownloadsPage.game.server.description"),
      onClick: onOpenDownloadGameServerModal,
    },
  ];

  return (
    <Flex direction="column" h="100%" minH={0}>
      <Flex align="center" justify="space-between" mb={4} flexWrap="wrap" gap={2}>
        <Heading size="sm" fontWeight="bold">
          {t("DownloadsPage.title")}
        </Heading>
        <SegmentedControl
          size="sm"
          colorScheme="blue"
          items={[
            { label: t("DownloadsPage.tab.game"), value: "game" },
            { label: t("DownloadsPage.tab.mod"), value: "mod" },
          ]}
          selected={tab}
          onSelectItem={(value) => setTab(value as DownloadTab)}
        />
      </Flex>

      <Flex
        flex="1"
        minH={0}
        gap={6}
        align="stretch"
        direction={{ base: "column", lg: "row" }}
      >
        <Box flex="1" minW={0} minH={0} overflow="auto" pr={2}>
          {tab === "game" && (
            <VStack align="stretch" spacing={5}>
              <Box
                borderRadius="6px"
                borderWidth="1px"
                borderColor="var(--sdcl-hairline)"
                bgGradient="linear(to-br, blue.500, blue.700)"
                color="white"
                p={6}
                position="relative"
                overflow="hidden"
                _after={{
                  content: '""',
                  position: "absolute",
                  right: "-8%",
                  top: "-40%",
                  w: "18rem",
                  h: "18rem",
                  borderRadius: "full",
                  bg: "whiteAlpha.200",
                }}
              >
                <VStack align="flex-start" spacing={2} position="relative" zIndex={1}>
                  <Text fontSize="xs" letterSpacing="0.28em" opacity={0.85}>
                    MINECRAFT
                  </Text>
                  <Heading size="md">{t("DownloadsPage.game.title")}</Heading>
                  <Text fontSize="sm" maxW="34rem" opacity={0.92}>
                    {t("DownloadsPage.game.description")}
                  </Text>
                  <Button
                    mt={2}
                    colorScheme="whiteAlpha"
                    bg="white"
                    color="blue.700"
                    _hover={{ bg: "blue.50" }}
                    onClick={onOpenCreateInstanceModal}
                    rightIcon={<Icon as={LuArrowRight} />}
                  >
                    {t("DownloadsPage.game.button")}
                  </Button>
                </VStack>
              </Box>

              <OptionItemGroup
                title={t("DownloadsPage.game.moreOptions")}
                items={gameEntries.map((entry) => ({
                  title: entry.title,
                  description: entry.description,
                  prefixElement: <Icon as={entry.icon} boxSize={4} />,
                  children: <Icon as={LuArrowRight} boxSize={3.5} />,
                  isFullClickZone: true,
                  onClick: entry.onClick,
                }))}
              />
            </VStack>
          )}

          {tab === "mod" && (
            <Box h="100%" minH="28rem">
              <ResourceDownloader
                resourceType={OtherResourceType.Mod}
                displayInModal={false}
              />
            </Box>
          )}
        </Box>

        <Box
          w={{ base: "100%", lg: "420px" }}
          flex={{ base: "0 0 auto", lg: "0 0 420px" }}
          minH={0}
          maxH={{ base: "40vh", lg: "none" }}
          className={cardStyles["card-front"]}
          overflow="hidden"
        >
          <DownloadTasksView />
        </Box>
      </Flex>

      <CreateInstanceModal
        isOpen={isCreateInstanceModalOpen}
        onClose={onCloseCreateInstanceModal}
      />
      <DownloadModpackModal
        isOpen={isDownloadModpackModalOpen}
        onClose={onCloseDownloadModpackModal}
      />
      <DownloadGameServerModal
        isOpen={isDownloadGameServerModalOpen}
        onClose={onCloseDownloadGameServerModal}
      />
    </Flex>
  );
};

export default DownloadsPage;
