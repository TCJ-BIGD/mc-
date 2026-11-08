import { ToastId, useToast as useChakraToast } from "@chakra-ui/react";
import { emit } from "@tauri-apps/api/event";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { useSharedModals } from "@/contexts/shared-modal";
import { useToast } from "@/contexts/toast";
import { OtherResourceType } from "@/enums/resource";
import {
  CreatedPTaskEventStatus,
  FailedPTaskEventStatus,
  GTaskEventPayload,
  GTaskEventStatusEnums,
  InProgressPTaskEventStatus,
  PTaskEventPayload,
  PTaskEventStatusEnums,
  StartedPTaskEventStatus,
  TaskDesc,
  TaskDescStatusEnums,
  TaskGroupDesc,
  TaskParam,
} from "@/models/task";
import { ConfigService } from "@/services/config";
import {
  EXTENSION_REFRESH_EVENT,
  ExtensionService,
} from "@/services/extension";
import { InstanceService } from "@/services/instance";
import { RESOURCE_REFRESH_EVENT } from "@/services/resource";
import { TaskService } from "@/services/task";
import {
  ThroughputSample,
  computeGroupProgress,
  estimateRemainingSeconds,
  sampleGroupSpeed,
} from "@/utils/task-progress";

/** How long progress ticks are batched before hitting React state. */
const PROGRESS_FLUSH_MS = 250;

interface TaskContextType {
  tasks: TaskGroupDesc[];
  generalPercent: number | undefined; // General progress percentage for all tasks
  handleScheduleProgressiveTaskGroup: (
    taskGroup: string,
    params: TaskParam[]
  ) => void;
  handleCancelProgressiveTaskGroup: (taskGroup: string) => void;
  handleDeleteProgressiveTaskGroup: (taskGroup: string) => void;
  handleStopProgressiveTaskGroup: (taskGroup: string) => void;
  handleResumeProgressiveTaskGroup: (taskGroup: string) => void;
  handleClearHistoryTaskGroups: () => void;
}

export const TaskContext = createContext<TaskContextType | undefined>(
  undefined
);

export const TaskContextProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const toast = useToast();
  const { close: closeToast } = useChakraToast();
  const { getInstanceList } = useGlobalData();
  const { config, getJavaInfos } = useLauncherConfig();
  const { openSharedModal, openGenericConfirmDialog } = useSharedModals();
  const [tasks, setTasks] = useState<TaskGroupDesc[]>([]);
  const { t } = useTranslation();
  const modLoaderLoadingToastRef = React.useRef<ToastId | null>(null);
  const optifineLoadingToastRef = React.useRef<ToastId | null>(null);

  // Throughput samples are measurement bookkeeping, not rendered state. Keep
  // them in a ref keyed by group name so concurrent groups never share a rate.
  const throughputRef = useRef<Map<string, ThroughputSample>>(new Map());

  // Recompute the derived counters of a group. `reorder` is skipped for plain
  // progress ticks: the ordering only depends on task status, so sorting the
  // whole list on every tick was pure overhead (and made rows jump around).
  const updateGroupInfo = useCallback(
    (group: TaskGroupDesc, reorder: boolean = true) => {
      if (group.status === GTaskEventStatusEnums.Completed) {
        group.taskDescs.forEach((t) => {
          t.status = TaskDescStatusEnums.Completed;
          t.current = t.total; // Ensure current is set to total for completed tasks
        });
      }

      const metrics = computeGroupProgress(group.taskDescs);
      group.finishedCount = metrics.finishedCount;
      group.progress = metrics.progress;

      // The old ETA was the remaining time of a single in-flight file: for a
      // 4438-file game client that is ~1 s while thousands of files are still
      // queued. Measure the whole group's byte rate over wall-clock time and
      // derive the ETA from the bytes that are actually left, so the time and
      // the speed shown next to it always share the same denominator.
      const sample = sampleGroupSpeed(
        throughputRef.current.get(group.taskGroup),
        metrics.knownCurrent,
        Date.now()
      );
      throughputRef.current.set(group.taskGroup, sample);
      group.speed = sample.speed > 0 ? sample.speed : undefined;
      const remainingSecs = estimateRemainingSeconds(
        metrics.remainingBytes,
        sample.speed
      );
      group.estimatedTime = remainingSecs
        ? { secs: remainingSecs, nanos: 0 }
        : undefined;

      group.taskDescs.forEach((t) => {
        t.progress = t.total ? (t.current * 100) / t.total : 0;
      });

      if (!reorder) return;

      group.taskDescs.sort((a, b) => {
        let level = (desc: TaskDesc) => {
          switch (desc.status) {
            case TaskDescStatusEnums.Failed:
              return 0;
            case TaskDescStatusEnums.InProgress:
              return 1;
            case TaskDescStatusEnums.Waiting:
              return 2;
            case TaskDescStatusEnums.Completed:
              return 4;
            default:
              return 3;
          }
        };
        return level(a) - level(b);
      });
    },
    []
  );

  // When a transfer stalls the backend stops emitting progress ticks, so the
  // last (optimistic) ETA would otherwise stay on screen forever. Re-evaluate
  // active groups once a second; the sampler decays the rate after 3 s and
  // the row then drops its ETA instead of showing a stale countdown.
  useEffect(() => {
    const timer = setInterval(() => {
      setTasks((prev) => {
        if (
          !prev.some(
            (g) =>
              g.status === GTaskEventStatusEnums.Started &&
              (g.speed || g.estimatedTime)
          )
        ) {
          return prev;
        }
        let changed = false;
        const next = prev.map((group) => {
          if (
            group.status !== GTaskEventStatusEnums.Started ||
            (!group.speed && !group.estimatedTime)
          ) {
            return group;
          }
          const copy: TaskGroupDesc = {
            ...group,
            taskDescs: group.taskDescs.map((t) => ({ ...t })),
          };
          updateGroupInfo(copy, false);
          if (
            copy.speed === group.speed &&
            copy.estimatedTime?.secs === group.estimatedTime?.secs
          ) {
            return group;
          }
          changed = true;
          return copy;
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [updateGroupInfo]);

  const handleRetrieveProgressTasks = useCallback(() => {
    TaskService.retrieveProgressiveTaskList().then((response) => {
      if (response.status === "success") {
        logger.info("Retrieved progressive tasks:", response.data);
        // info(JSON.stringify(response.data));
        setTasks((prevTasks) => {
          let tasks = response.data
            .map((group) => {
              let prevGroup = prevTasks?.find(
                (t) => t.taskGroup === group.taskGroup
              );
              if (prevGroup) return prevGroup;
              updateGroupInfo(group);
              return group;
            })
            .filter(
              (group) => group.status !== GTaskEventStatusEnums.Cancelled
            );
          tasks.sort((a, b) => {
            let { timestamp: aTime } = parseTaskGroup(a.taskGroup);
            let { timestamp: bTime } = parseTaskGroup(b.taskGroup);
            return bTime - aTime; // Sort by timestamp descending
          });
          return tasks;
        });
      } else {
        toast({
          title: response.message,
          description: response.details,
          status: "error",
        });
      }
    });
  }, [toast, updateGroupInfo]);

  useEffect(() => {
    handleRetrieveProgressTasks();
  }, [handleRetrieveProgressTasks]);

  const handleScheduleProgressiveTaskGroup = useCallback(
    (taskGroup: string, params: TaskParam[]) => {
      TaskService.scheduleProgressiveTaskGroup(taskGroup, params).then(
        (response) => {
          // success toast will now be called by task context group listener
          if (response.status !== "success") {
            toast({
              title: response.message,
              description: response.details,
              status: "error",
            });
          }
        }
      );
    },
    [toast]
  );

  const handleCancelProgressiveTaskGroup = useCallback(
    (taskGroup: string) => {
      TaskService.cancelProgressiveTaskGroup(taskGroup).then((response) => {
        if (response.status !== "success") {
          toast({
            title: response.message,
            description: response.details,
            status: "error",
          });
        }
      });
    },
    [toast]
  );

  const handleStopProgressiveTaskGroup = useCallback(
    (taskGroup: string) => {
      TaskService.stopProgressiveTaskGroup(taskGroup).then((response) => {
        if (response.status !== "success") {
          toast({
            title: response.message,
            description: response.details,
            status: "error",
          });
        }
      });
    },
    [toast]
  );

  const handleResumeProgressiveTaskGroup = useCallback(
    (taskGroup: string) => {
      TaskService.resumeProgressiveTaskGroup(taskGroup).then((response) => {
        if (response.status !== "success") {
          toast({
            title: response.message,
            description: response.details,
            status: "error",
          });
        }
      });
    },
    [toast]
  );

  const isActiveGroup = (t: TaskGroupDesc) =>
    t.status === GTaskEventStatusEnums.Started ||
    t.status === GTaskEventStatusEnums.Stopped;

  const handleClearHistoryTaskGroups = useCallback(() => {
    setTasks((prev) => {
      prev
        .filter((t) => !isActiveGroup(t))
        .forEach((group) => {
          throughputRef.current.delete(group.taskGroup);
          TaskService.deleteProgressiveTaskGroup(group.taskGroup);
        });
      return prev.filter(isActiveGroup);
    });
  }, []);

  // Progress events arrive once per second per running task; a big modpack runs
  // dozens of downloads in parallel, so every consumer of this context used to
  // re-render dozens of times per second. Coalesce them and flush a few times
  // per second instead — visually identical, a fraction of the work.
  const pendingProgressRef = useRef<Map<number, PTaskEventPayload>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Status events (created / started / completed / cancelled / …). Drained in a
  // single tick so N events cost one render.
  const pendingStatusRef = useRef<PTaskEventPayload[]>([]);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Groups the user explicitly deleted. Late IPC events (progress ticks, the
  // trailing group-level Cancelled notification) must not recreate the row.
  const removedGroupsRef = useRef<Set<string>>(new Set());

  const flushProgress = useCallback(() => {
    if (flushTimerRef.current !== null) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const pending = pendingProgressRef.current;
    if (pending.size === 0) return;
    const items = Array.from(pending.values());
    pending.clear();

    setTasks((prevTasks) => {
      const byGroup = new Map<
        string,
        Map<number, InProgressPTaskEventStatus>
      >();
      for (const item of items) {
        let updates = byGroup.get(item.taskGroup);
        if (!updates) {
          updates = new Map();
          byGroup.set(item.taskGroup, updates);
        }
        updates.set(item.id, item.event as InProgressPTaskEventStatus);
      }

      let changed = false;
      const nextTasks = prevTasks.map((group) => {
        // Never revive a cancelled group with a late progress tick.
        if (group.status === GTaskEventStatusEnums.Cancelled) return group;
        const updates = byGroup.get(group.taskGroup);
        if (!updates) return group;

        let groupChanged = false;
        const taskDescs = group.taskDescs.map((desc) => {
          const update = updates.get(desc.taskId);
          if (!update) return desc;
          groupChanged = true;
          return {
            ...desc,
            current: update.current,
            status: TaskDescStatusEnums.InProgress,
            estimatedTime: update.estimatedTime,
            speed: update.speed,
          };
        });
        if (!groupChanged) return group;

        changed = true;
        const nextGroup: TaskGroupDesc = { ...group, taskDescs };
        updateGroupInfo(nextGroup, false);
        return nextGroup;
      });

      return changed ? nextTasks : prevTasks;
    });
  }, [updateGroupInfo]);

  const scheduleProgressFlush = useCallback(() => {
    if (flushTimerRef.current !== null) return;
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      flushProgress();
    }, PROGRESS_FLUSH_MS);
  }, [flushProgress]);

  // Remove one task group AND the files it downloaded. A running/paused group
  // has to be cancelled first (`delete_progressive_task_group` refuses active
  // groups); finished groups just drop their backend record. Files are removed
  // afterwards, once the aborted writers have released their handles.
  const handleDeleteProgressiveTaskGroup = useCallback(
    (taskGroup: string) => {
      const group = tasks.find((g) => g.taskGroup === taskGroup);
      const isActive =
        group?.status === GTaskEventStatusEnums.Started ||
        group?.status === GTaskEventStatusEnums.Stopped;
      const paths = Array.from(
        new Set(
          (group?.taskDescs ?? [])
            .map((desc) => desc.payload.dest)
            .filter((p): p is string => typeof p === "string" && p.length > 0)
        )
      );

      removedGroupsRef.current.add(taskGroup);
      throughputRef.current.delete(taskGroup);
      for (const [id, queued] of pendingProgressRef.current) {
        if (queued.taskGroup === taskGroup)
          pendingProgressRef.current.delete(id);
      }
      pendingStatusRef.current = pendingStatusRef.current.filter(
        (queued) => queued.taskGroup !== taskGroup
      );
      setTasks((prev) => prev.filter((g) => g.taskGroup !== taskGroup));

      const stopGroup = isActive
        ? TaskService.cancelProgressiveTaskGroup(taskGroup)
        : TaskService.deleteProgressiveTaskGroup(taskGroup);
      stopGroup
        .then((response) => {
          if (response.status !== "success") {
            toast({
              title: response.message,
              description: response.details,
              status: "error",
            });
          }
          return paths.length
            ? TaskService.deleteDownloadTaskFiles(paths)
            : null;
        })
        .then((res) => {
          if (!res) return;
          if (res.status !== "success") {
            toast({
              title: res.message,
              description: res.details,
              status: "error",
            });
            return;
          }
          if (res.data.failed.length > 0) {
            toast({
              title: t("DownloadTasksPage.label.deleteFilesFailed", {
                count: res.data.failed.length,
              }),
              status: "error",
            });
          } else if (res.data.deleted > 0) {
            toast({
              title: t("DownloadTasksPage.label.deletedFiles", {
                count: res.data.deleted,
              }),
              status: "success",
            });
          }
        });

      // A cancelled group emits at most one trailing event; the guard can then
      // go away so the set does not grow with every deleted history entry.
      setTimeout(() => removedGroupsRef.current.delete(taskGroup), 2000);
    },
    [tasks, t, toast]
  );

  useEffect(() => {
    // Applies a single status event. Kept as its own function so a burst of them
    // (cancelling a group with hundreds of tasks) can be drained inside one
    // timer tick, where React batches the updates into a single render.
    const applyTaskEvent = (payload: PTaskEventPayload) => {
      setTasks((prevTasks) => {
        // A deleted group must not be revived by a queued per-task event.
        if (removedGroupsRef.current.has(payload.taskGroup)) return prevTasks;
        const group = prevTasks?.find((t) => t.taskGroup === payload.taskGroup);

        // Once a group is cancelled, discard leftover per-task events. Late
        // InProgress / Completed ticks would otherwise resurrect the row.
        if (
          payload.event.status !== PTaskEventStatusEnums.Created &&
          group?.status === GTaskEventStatusEnums.Cancelled
        ) {
          return prevTasks;
        }

        switch (payload.event.status) {
          case PTaskEventStatusEnums.Created: {
            if (group) {
              if (group.taskDescs.some((t) => t.taskId === payload.id)) {
                // info(
                //   `Task ${payload.id} already exists in group ${payload.taskGroup}`
                // );
              } else if (
                group.taskDescs.some(
                  (t) =>
                    t.payload.dest ===
                    (payload.event as CreatedPTaskEventStatus).desc.payload.dest
                )
              ) {
                // It' a retrial task emitted from the backend
                group.taskDescs = group.taskDescs.map((t) => {
                  if (
                    t.payload.dest ===
                    (payload.event as CreatedPTaskEventStatus).desc.payload.dest
                  ) {
                    t = (payload.event as CreatedPTaskEventStatus).desc;
                  }
                  return t;
                });
              } else {
                group.taskDescs.unshift(payload.event.desc);
                // info(`Added task ${payload.id} to group ${payload.taskGroup}`);
                updateGroupInfo(group);
              }
            } else {
              // info(`Creating new task group ${payload.taskGroup}`);
              // Create a new task group if it doesn't exist
              let newGroup: TaskGroupDesc = {
                status: GTaskEventStatusEnums.Started,
                taskGroup: payload.taskGroup,
                taskDescs: [payload.event.desc],
              };
              updateGroupInfo(newGroup);
              return [newGroup, ...(prevTasks || [])];
            }
            break;
          }

          case PTaskEventStatusEnums.Started: {
            if (!group) return prevTasks;
            group.taskDescs = group.taskDescs.map((t) => {
              if (t.taskId === payload.id) {
                t.status = TaskDescStatusEnums.InProgress;
                t.total = (payload.event as StartedPTaskEventStatus).total;
              }
              return t;
            });
            updateGroupInfo(group);
            break;
          }

          case PTaskEventStatusEnums.Completed: {
            if (!group) return prevTasks;
            group.taskDescs = group.taskDescs.map((t) => {
              if (t.taskId === payload.id) {
                t.status = TaskDescStatusEnums.Completed;
                t.current = t.total;
              }
              return t;
            });
            // info(`Task ${payload.id} completed in group ${payload.taskGroup}`);
            updateGroupInfo(group);
            break;
          }

          case PTaskEventStatusEnums.Stopped: {
            if (!group) return prevTasks;
            group.taskDescs = group.taskDescs.map((t) => {
              if (t.taskId === payload.id) {
                t.status = TaskDescStatusEnums.Stopped;
              }
              return t;
            });
            updateGroupInfo(group);
            break;
          }

          case PTaskEventStatusEnums.Cancelled: {
            if (!group) return prevTasks;
            group.taskDescs = group.taskDescs.map((t) => {
              if (t.taskId === payload.id) {
                t.status = TaskDescStatusEnums.Cancelled;
              }
              return t;
            });
            updateGroupInfo(group);
            // info(`Task ${payload.id} cancelled in group ${payload.taskGroup}`);
            break;
          }

          case PTaskEventStatusEnums.Failed: {
            logger.error(
              `Task ${payload.id} failed in group ${payload.taskGroup}: ${
                (payload.event as FailedPTaskEventStatus).reason
              }`
            );
            if (!group) return prevTasks;
            group.taskDescs = group.taskDescs.map((t) => {
              if (t.taskId === payload.id) {
                t.status = TaskDescStatusEnums.Failed;
                t.reason = (payload.event as FailedPTaskEventStatus).reason;
              }
              return t;
            });
            updateGroupInfo(group);
            // info(`Task ${payload.id} failed in group ${payload.taskGroup}`);
            break;
          }

          default:
            break;
        }

        return [...prevTasks];
      });
    };

    const unlisten = TaskService.onProgressiveTaskUpdate(
      (payload: PTaskEventPayload) => {
        // Progress ticks are coalesced and flushed on their own cadence;
        // status changes are drained on the next tick so a burst of them
        // results in one batched render instead of one render per event.
        if (payload.event.status === PTaskEventStatusEnums.InProgress) {
          pendingProgressRef.current.set(payload.id, payload);
          scheduleProgressFlush();
          return;
        }
        flushProgress();
        pendingStatusRef.current.push(payload);
        if (statusTimerRef.current === null) {
          statusTimerRef.current = setTimeout(() => {
            statusTimerRef.current = null;
            const batch = pendingStatusRef.current.splice(0);
            for (const item of batch) applyTaskEvent(item);
          }, 0);
        }
      }
    );

    return () => {
      unlisten();
      if (flushTimerRef.current !== null) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (statusTimerRef.current !== null) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
    };
  }, [t, toast, updateGroupInfo, flushProgress, scheduleProgressFlush]);

  useEffect(() => {
    const unlisten = TaskService.onTaskGroupUpdate(
      (payload: GTaskEventPayload) => {
        logger.info(`Received task group update: ${payload.event}`);
        // Swallow the trailing Cancelled notification for a deleted group,
        // including its toast, so "delete" never reports "cancelled".
        if (removedGroupsRef.current.has(payload.taskGroup)) {
          if (payload.event === GTaskEventStatusEnums.Cancelled)
            removedGroupsRef.current.delete(payload.taskGroup);
          return;
        }
        // A finished/cancelled/paused group no longer needs its throughput
        // sample. Starting again measures a fresh window instead of reusing a
        // rate from before the pause.
        if (payload.event !== GTaskEventStatusEnums.Started) {
          throughputRef.current.delete(payload.taskGroup);
        }
        if (payload.event === GTaskEventStatusEnums.Cancelled) {
          // The backend now emits only one group event for a cancel. Drop
          // anything still queued for this group so late per-task events
          // cannot flip rows back to "downloading".
          for (const [id, queued] of pendingProgressRef.current) {
            if (queued.taskGroup === payload.taskGroup)
              pendingProgressRef.current.delete(id);
          }
          pendingStatusRef.current = pendingStatusRef.current.filter(
            (queued) => queued.taskGroup !== payload.taskGroup
          );
        }
        setTasks((prevTasks) => {
          let newTasks = prevTasks.map((task) => {
            if (task.taskGroup === payload.taskGroup) {
              if (payload.event === GTaskEventStatusEnums.Cancelled) {
                // Fold the whole group in one pass instead of waiting for
                // thousands of per-task Cancelled events.
                task.taskDescs = task.taskDescs.map((t) =>
                  t.status === TaskDescStatusEnums.Completed ||
                  t.status === TaskDescStatusEnums.Failed ||
                  t.status === TaskDescStatusEnums.Cancelled
                    ? t
                    : { ...t, status: TaskDescStatusEnums.Cancelled }
                );
                updateGroupInfo(task, false);
              }
              task.status = payload.event;
              // A paused/finished/cancelled group has no live measurement.
              // Clear it so the floating indicator never shows a stale rate.
              if (payload.event !== GTaskEventStatusEnums.Started) {
                task.speed = undefined;
                task.estimatedTime = undefined;
              }
              if (payload.event === GTaskEventStatusEnums.Completed) {
                task.taskDescs.forEach((t) => {
                  if (
                    t.status === TaskDescStatusEnums.Waiting ||
                    t.status === TaskDescStatusEnums.InProgress
                  ) {
                    t.status = TaskDescStatusEnums.Completed;
                    t.current = t.total;
                  } else if (t.status === TaskDescStatusEnums.Failed) {
                    task.status = GTaskEventStatusEnums.Failed;
                    payload.event = GTaskEventStatusEnums.Failed;
                  }
                });
              }
            }
            return task;
          });

          const { name, params } = parseTaskGroup(payload.taskGroup);

          // `toast()` inside a setState updater runs during the render phase;
          // React warns and schedules an extra render (visible when cancelling
          // large groups). Defer it to a microtask instead.
          queueMicrotask(() => {
            toast({
              status:
                payload.event === GTaskEventStatusEnums.Failed
                  ? "error"
                  : "success",
              title: t(
                `Services.task.onTaskGroupUpdate.status.${payload.event}`,
                {
                  param: t(`DownloadTasksPage.task.${name}`, params),
                }
              ),
            });
          });

          if (payload.event === GTaskEventStatusEnums.Completed) {
            switch (name) {
              case "game-client":
              case "change-mod-loader":
                getInstanceList(true);
                break;
              case "change-optifine":
                getInstanceList(true);
                break;
              case "game-client-w-java":
                getInstanceList(true);
                getJavaInfos(true);
                break;
              case "forge-libraries":
              case "cleanroom-libraries":
              case "neoforge-libraries":
                if (params.param || params.param1) {
                  const instanceId = params.param || params.param1;
                  let instanceName = getInstanceList()?.find(
                    (i) => i.id === instanceId
                  )?.name;
                  if (modLoaderLoadingToastRef.current) return newTasks;
                  modLoaderLoadingToastRef.current = toast({
                    title: t(
                      "Services.instance.finishModLoaderInstall.loading",
                      {
                        instanceName,
                      }
                    ),
                    status: "loading",
                  });
                  InstanceService.finishModLoaderInstall(instanceId).then(
                    (response) => {
                      if (modLoaderLoadingToastRef.current) {
                        closeToast(modLoaderLoadingToastRef.current);
                        modLoaderLoadingToastRef.current = null;
                      }
                      if (response.status === "success") {
                        getInstanceList(true);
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
                    }
                  );
                }
                break;
              case "optifine-libraries":
                if (params.param || params.param1) {
                  const instanceId = params.param || params.param1;
                  let instanceName = getInstanceList()?.find(
                    (i) => i.id === instanceId
                  )?.name;
                  if (optifineLoadingToastRef.current) return newTasks;
                  optifineLoadingToastRef.current = toast({
                    title: t(
                      "Services.instance.finishOptiFineLoaderInstall.loading",
                      {
                        instanceName,
                      }
                    ),
                    status: "loading",
                  });
                  InstanceService.finishOptiFineLoaderInstall(instanceId).then(
                    (response) => {
                      if (optifineLoadingToastRef.current) {
                        closeToast(optifineLoadingToastRef.current);
                        optifineLoadingToastRef.current = null;
                      }
                      if (response.status === "success") {
                        getInstanceList(true);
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
                    }
                  );
                }
                break;
              case "mod":
              case "mod-update":
                emit(RESOURCE_REFRESH_EVENT, OtherResourceType.Mod);
                break;
              case "resourcepack":
                emit(RESOURCE_REFRESH_EVENT, OtherResourceType.ResourcePack);
                break;
              case "shader":
                emit(RESOURCE_REFRESH_EVENT, OtherResourceType.ShaderPack);
                break;
              case "modpack": {
                let group = newTasks.find(
                  (t) => t.taskGroup === payload.taskGroup
                );
                if (group && group.taskDescs.length > 0) {
                  openSharedModal("import-modpack", {
                    path: group.taskDescs[0].payload.dest,
                  });
                }
                break;
              }
              case "launcher-update": {
                let group = newTasks.find(
                  (t) => t.taskGroup === payload.taskGroup
                );
                if (group && group.taskDescs.length > 0) {
                  const isWinInstaller =
                    config.basicInfo.osType === "windows" &&
                    !config.basicInfo.isPortable;
                  openGenericConfirmDialog({
                    title: t("RestartForUpdateConfirmDialog.title"),
                    body: t(
                      `RestartForUpdateConfirmDialog.${isWinInstaller ? "bodyWinInstaller" : "body"}`
                    ),
                    btnOK: t(
                      `RestartForUpdateConfirmDialog.button.${isWinInstaller ? "install" : "restart"}`
                    ),
                    btnCancel: t("RestartForUpdateConfirmDialog.button.later"),
                    onOKCallback: () => {
                      ConfigService.installLauncherUpdate(
                        group.taskDescs[0].payload.filename || "",
                        true
                      ).then((response) => {
                        if (response.status !== "success") {
                          toast({
                            title: response.message,
                            description: response.details,
                            status: "error",
                          });
                        }
                      });
                    },
                    onCancelCallback: () => {
                      ConfigService.installLauncherUpdate(
                        group.taskDescs[0].payload.filename || "",
                        false
                      ).then((response) => {
                        if (response.status !== "success") {
                          toast({
                            title: response.message,
                            description: response.details,
                            status: "error",
                          });
                        }
                      });
                    },
                  });
                }
                break;
              }
              case "extension-update": {
                let group = newTasks.find(
                  (t) => t.taskGroup === payload.taskGroup
                );
                const task = group?.taskDescs[0];
                const expectedIdentifier = params.param1;
                const newVersion = params.param2 || "";

                if (task && expectedIdentifier) {
                  openGenericConfirmDialog({
                    title: t("ExtensionUpdateConfirmDialog.title"),
                    body: t("ExtensionUpdateConfirmDialog.body", {
                      identifier: expectedIdentifier,
                      version: newVersion,
                      src: task.payload.src,
                    }),
                    onOKCallback: () => {
                      ExtensionService.addExtension(
                        task.payload.dest,
                        expectedIdentifier
                      ).then((response) => {
                        if (response.status === "success") {
                          toast({
                            title: response.message,
                            status: "success",
                          });
                          emit(EXTENSION_REFRESH_EVENT);
                        } else {
                          toast({
                            title: response.message,
                            description: response.details,
                            status: "error",
                          });
                        }
                      });
                    },
                  });
                }
                break;
              }
              case "mojang-java":
                getJavaInfos(true);
                break;
              default:
                break;
            }
          }

          return newTasks;
        });
      }
    );
    return () => {
      unlisten();
    };
  }, [
    t,
    toast,
    closeToast,
    getInstanceList,
    updateGroupInfo,
    getJavaInfos,
    openSharedModal,
    openGenericConfirmDialog,
    config.basicInfo.osType,
    config.basicInfo.isPortable,
  ]);

  // Derived, not stored: computing it in an effect meant every task update
  // triggered a second render pass over the whole tree.
  const generalPercent = useMemo(() => {
    const running = tasks.filter(
      (t) => t.status === GTaskEventStatusEnums.Started
    );
    if (running.length === 0) return undefined;
    return running.reduce(
      (acc, group) => acc + (group.progress ?? 0) / running.length,
      0
    );
  }, [tasks]);

  // Keep the provider value stable so context consumers only re-render when the
  // task list actually changes, not on every parent render.
  const contextValue = useMemo(
    () => ({
      tasks,
      generalPercent,
      handleScheduleProgressiveTaskGroup,
      handleCancelProgressiveTaskGroup,
      handleDeleteProgressiveTaskGroup,
      handleStopProgressiveTaskGroup,
      handleResumeProgressiveTaskGroup,
      handleClearHistoryTaskGroups,
    }),
    [
      tasks,
      generalPercent,
      handleScheduleProgressiveTaskGroup,
      handleCancelProgressiveTaskGroup,
      handleDeleteProgressiveTaskGroup,
      handleStopProgressiveTaskGroup,
      handleResumeProgressiveTaskGroup,
      handleClearHistoryTaskGroups,
    ]
  );

  return (
    <TaskContext.Provider value={contextValue}>{children}</TaskContext.Provider>
  );
};

export const useTaskContext = (): TaskContextType => {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error("useTaskContext must be used within a TaskContextProvider");
  }
  return context;
};

export const parseTaskGroup = (
  taskGroup: string
): {
  name: string;
  params: Record<string, string>;
  timestamp: number;
  isRetry: boolean;
  rawName: string;
} => {
  const lastAtIndex = taskGroup.lastIndexOf("@");
  let rawName: string;
  let timestamp: number;

  if (lastAtIndex === -1) {
    rawName = taskGroup;
    timestamp = Date.now();
  } else {
    rawName = taskGroup.substring(0, lastAtIndex);
    timestamp = parseInt(taskGroup.substring(lastAtIndex + 1));
  }

  const [name, paramString] = rawName.split("?");
  const params = paramString ? paramString.split("&") : [];

  return {
    name: name.replace(/^retry-/, ""),
    params:
      params.length === 1
        ? { param: params[0] }
        : Object.fromEntries(
            params.map((param, index) => [`param${index + 1}`, param])
          ),
    isRetry: name.startsWith("retry-"),
    timestamp: timestamp,
    rawName,
  };
};
