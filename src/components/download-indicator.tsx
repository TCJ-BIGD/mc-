import {
  Box,
  Center,
  CircularProgress,
  CircularProgressLabel,
  HStack,
  Icon,
  Text,
  Tooltip,
  VStack,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  LuArrowDownToLine,
  LuArrowUpRight,
  LuCheck,
  LuCircleAlert,
} from "react-icons/lu";
import { useLauncherConfig } from "@/contexts/config";
import { parseTaskGroup, useTaskContext } from "@/contexts/task";
import {
  GTaskEventStatusEnums,
  TaskDescStatusEnums,
  TaskGroupDesc,
} from "@/models/task";
import widgetStyles from "@/styles/download-widget.module.css";
import { formatByteSize } from "@/utils/string";

// The bubble is a free-floating overlay: it can be dragged anywhere in the
// window, remembers where it was left, and unfolds into a capsule that shows
// what is downloading right now.
const STORAGE_KEY = "sdcl.download-bubble.position";
const COLLAPSED_SIZE = 36;
const CAPSULE_WIDTH = 288;
const CAPSULE_HEIGHT = 52;
const EDGE_MARGIN = 10;
// A pointer that travels less than this is a click, not a drag. Without it the
// rail-style "grab and slide" gesture would swallow every tap.
const DRAG_THRESHOLD = 4;

type Position = { x: number; y: number };

const clampToViewport = (
  x: number,
  y: number,
  width: number,
  height: number
): Position => {
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - width - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - height - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, y), maxY),
  };
};

export const DownloadIndicator: React.FC = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const { tasks, generalPercent } = useTaskContext();
  const primaryColor = config.appearance.theme.primaryColor;

  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showCheckIcon, setShowCheckIcon] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<Position | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const isAllCompleted =
    tasks.length > 0 &&
    tasks.every(
      (group) =>
        group.status === GTaskEventStatusEnums.Completed ||
        group.status === GTaskEventStatusEnums.Cancelled
    ) &&
    tasks.some((group) => group.status === GTaskEventStatusEnums.Completed);

  const hasError = tasks.some(
    (group) => group.status === GTaskEventStatusEnums.Failed
  );

  const activeGroup: TaskGroupDesc | undefined =
    tasks.find((group) => group.status === GTaskEventStatusEnums.Started) ??
    tasks.find((group) => group.status === GTaskEventStatusEnums.Stopped);

  const inProgressDescs =
    activeGroup?.taskDescs.filter(
      (desc) => desc.status === TaskDescStatusEnums.InProgress
    ) ?? [];
  const currentFileName = inProgressDescs[0]?.payload.filename;
  // Use the same group-level throughput the download panel shows. Summing the
  // per-file speeds misses files that finish inside the backend's 1 s report
  // interval, so the bubble and the panel used to disagree.
  const currentSpeed = activeGroup?.speed ?? 0;

  const finishedCount = tasks.reduce(
    (sum, group) => sum + (group.finishedCount ?? 0),
    0
  );
  const totalCount = tasks.reduce(
    (sum, group) => sum + group.taskDescs.length,
    0
  );

  const rawPercent = activeGroup
    ? (generalPercent ?? activeGroup.progress ?? 0)
    : isAllCompleted
      ? 100
      : 0;
  const percent = Math.max(0, Math.min(100, Math.round(rawPercent)));

  const formatGroupTitle = useCallback(
    (taskGroup: string) => {
      const { name, params, isRetry } = parseTaskGroup(taskGroup);
      return `${isRetry ? `${t("DownloadTasksPage.task.retry")} ` : ""}${t(
        `DownloadTasksPage.task.${name}`,
        params
      )}`;
    },
    [t]
  );

  // The file being written is the most concrete thing to show; the group name
  // ("模组" / "资源包") is context, and the finished/total pair answers "how much
  // longer" without a second glance at the bar.
  const groupLabel = activeGroup
    ? formatGroupTitle(activeGroup.taskGroup)
    : undefined;
  const headline =
    currentFileName ??
    groupLabel ??
    (hasError
      ? t("DownloadTasksPage.label.error")
      : t("DownloadTasksPage.label.completed"));
  const detail = `${finishedCount}/${totalCount}`;

  // Reveal the check mark for a while once everything is done.
  useEffect(() => {
    if (isAllCompleted) {
      setShowCheckIcon(true);
      const timer = setTimeout(() => setShowCheckIcon(false), 10000);
      return () => clearTimeout(timer);
    }
    setShowCheckIcon(false);
  }, [isAllCompleted]);

  // Restore the saved spot (or park the bubble in the bottom-right corner).
  useEffect(() => {
    setMounted(true);
    let saved: Position | null = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Position>;
        if (typeof parsed.x === "number" && typeof parsed.y === "number") {
          saved = { x: parsed.x, y: parsed.y };
        }
      }
    } catch {
      saved = null;
    }
    const initial = saved ?? {
      x: window.innerWidth - COLLAPSED_SIZE - 22,
      // parked above the corner, not in it: the home page puts its primary
      // "launch" button and the settings gear right in the bottom-right corner
      y: window.innerHeight - COLLAPSED_SIZE - 148,
    };
    const next = clampToViewport(
      initial.x,
      initial.y,
      COLLAPSED_SIZE,
      COLLAPSED_SIZE
    );
    positionRef.current = next;
    setPosition(next);
  }, []);

  // Debounced persistence: dragging updates `position` on every move, but the
  // stored value only has to be right once the pointer rests.
  useEffect(() => {
    if (!position) return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(position));
      } catch {
        // storage can be unavailable in private contexts; position is cosmetic
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [position]);

  // Keep the bubble inside the window when it is resized.
  useEffect(() => {
    const handleResize = () => {
      const el = rootRef.current;
      const current = positionRef.current;
      if (!el || !current) return;
      const rect = el.getBoundingClientRect();
      const next = clampToViewport(
        current.x,
        current.y,
        rect.width,
        rect.height
      );
      positionRef.current = next;
      setPosition(next);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // The capsule is wider than the bubble, so a bubble parked against the right
  // edge has to step left before unfolding.
  useEffect(() => {
    if (!expanded) return;
    const el = rootRef.current;
    const current = positionRef.current;
    if (!el || !current) return;
    const rect = el.getBoundingClientRect();
    if (
      rect.right <= window.innerWidth - EDGE_MARGIN &&
      rect.bottom <= window.innerHeight - EDGE_MARGIN
    ) {
      return;
    }
    const next = clampToViewport(current.x, current.y, rect.width, rect.height);
    positionRef.current = next;
    setPosition(next);
  }, [expanded]);

  // Click anywhere else, or press Esc, to fold the capsule back.
  useEffect(() => {
    if (!expanded) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setExpanded(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [expanded]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      setDragging(true);
    }
    const rect = rootRef.current?.getBoundingClientRect();
    const next = clampToViewport(
      drag.originX + dx,
      drag.originY + dy,
      rect?.width ?? COLLAPSED_SIZE,
      rect?.height ?? COLLAPSED_SIZE
    );
    positionRef.current = next;
    setPosition(next);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setDragging(false);
    // A drag never counts as a click — otherwise sliding the bubble around
    // would unfold the capsule every time it is let go.
    if (!drag.moved) setExpanded((value) => !value);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setExpanded((value) => !value);
    }
  };

  const handleOpenDownloadsPage = () => {
    setExpanded(false);
    if (router.pathname !== "/downloads") router.push("/downloads");
  };

  if (!mounted || !position || tasks.length === 0) return null;

  const accentColor = `var(--chakra-colors-${primaryColor}-500)`;

  const statusIcon = (
    <Box position="relative" boxSize="26px">
      <Center w="100%" h="100%">
        <Icon as={LuArrowDownToLine} boxSize={3.5} />
      </Center>
      {isAllCompleted && (
        <Box
          position="absolute"
          bottom="0"
          right="2px"
          opacity={showCheckIcon ? 1 : 0}
          transition="opacity 0.5s ease-in-out"
        >
          <Icon
            as={LuCheck}
            boxSize={2}
            bgColor={accentColor}
            color="white"
            borderRadius="full"
            padding="1.5px"
          />
        </Box>
      )}
      {hasError && (
        <Icon
          as={LuCircleAlert}
          boxSize={2}
          bgColor="yellow.500"
          color="white"
          position="absolute"
          bottom="4px"
          right="2px"
          borderRadius="full"
        />
      )}
    </Box>
  );

  return createPortal(
    <Tooltip
      label={t("DownloadTasksPage.title")}
      placement="top"
      openDelay={400}
      isDisabled={dragging || expanded}
    >
      <Box
        ref={rootRef}
        role="button"
        tabIndex={0}
        aria-label={t("DownloadTasksPage.title")}
        aria-expanded={expanded}
        className={widgetStyles.bubble}
        data-sdcl-download-bubble
        data-dragging={dragging}
        data-expanded={expanded}
        style={{
          left: `${position.x}px`,
          top: `${position.y}px`,
          width: expanded ? `${CAPSULE_WIDTH}px` : `${COLLAPSED_SIZE}px`,
          height: expanded ? `${CAPSULE_HEIGHT}px` : `${COLLAPSED_SIZE}px`,
        }}
        zIndex={1100}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        {expanded ? (
          <HStack spacing={2.5} w="100%" minW={0}>
            <Box flexShrink={0} color={accentColor}>
              {!isAllCompleted && !hasError ? (
                <CircularProgress
                  color={`${primaryColor}.500`}
                  size="26px"
                  thickness="14px"
                  value={percent}
                >
                  <CircularProgressLabel>
                    <Center w="100%">
                      <Icon as={LuArrowDownToLine} boxSize={3} />
                    </Center>
                  </CircularProgressLabel>
                </CircularProgress>
              ) : (
                <Box color="var(--sdcl-ink-800)">{statusIcon}</Box>
              )}
            </Box>

            <VStack
              align="stretch"
              spacing={1.5}
              flex="1"
              minW={0}
              className={widgetStyles.label}
            >
              <HStack spacing={2} justify="space-between" minW={0}>
                <Text fontSize="11px" fontWeight="500" noOfLines={1}>
                  {headline}
                </Text>
                <Text
                  fontSize="10px"
                  color="var(--sdcl-ink-500)"
                  flexShrink={0}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {currentSpeed > 0
                    ? `${formatByteSize(currentSpeed)}/s`
                    : `${percent}%`}
                </Text>
              </HStack>
              <Box className={widgetStyles.track}>
                <Box
                  className={widgetStyles.fill}
                  style={{
                    width: `${percent}%`,
                    backgroundColor: accentColor,
                  }}
                />
              </Box>
              <Text
                fontSize="10px"
                color="var(--sdcl-ink-500)"
                noOfLines={1}
                lineHeight="1"
              >
                {detail}
              </Text>
            </VStack>

            <Box
              as="button"
              type="button"
              aria-label={t("DownloadTasksPage.title")}
              onPointerDown={(event: React.PointerEvent<HTMLButtonElement>) =>
                event.stopPropagation()
              }
              onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
                event.stopPropagation();
                handleOpenDownloadsPage();
              }}
              display="flex"
              alignItems="center"
              justifyContent="center"
              boxSize="22px"
              flexShrink={0}
              borderRadius="full"
              color="var(--sdcl-ink-500)"
              cursor="pointer"
              _hover={{
                backgroundColor: "var(--sdcl-surface-muted)",
                color: "var(--sdcl-ink-800)",
              }}
            >
              <Icon as={LuArrowUpRight} boxSize={3.5} />
            </Box>
          </HStack>
        ) : !isAllCompleted && !hasError ? (
          <CircularProgress
            color={`${primaryColor}.500`}
            size="24px"
            value={percent}
          >
            <CircularProgressLabel>
              <Center w="100%">
                <Icon as={LuArrowDownToLine} boxSize={3} />
              </Center>
            </CircularProgressLabel>
          </CircularProgress>
        ) : (
          statusIcon
        )}
      </Box>
    </Tooltip>,
    document.body
  );
};
