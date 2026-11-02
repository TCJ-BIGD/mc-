import { Box, IconButton, Image, Tag, Text } from "@chakra-ui/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuImages, LuSettings2 } from "react-icons/lu";
import { CardState } from "@/components/card-rail";
import WorldManageModal from "@/components/modals/world-manage-modal";
import { AggregatedWorld } from "@/components/worlds-view";
import { useLauncherConfig } from "@/contexts/config";
import { ScreenshotInfo } from "@/models/instance/misc";
import { InstanceService } from "@/services/instance";
import styles from "@/styles/world-card.module.css";
import { UNIXToISOString, formatRelativeTime } from "@/utils/datetime";
import { getInstancesBasePath } from "@/utils/route";

interface WorldCardProps {
  world: AggregatedWorld;
  state: CardState;
  /** real index within the rail; used for aria-activedescendant */
  index: number;
  onSelect: () => void;
}

const WorldCard: React.FC<WorldCardProps> = ({
  world,
  state,
  index,
  onSelect,
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;
  const [imgError, setImgError] = useState(false);
  const [screenshots, setScreenshots] = useState<ScreenshotInfo[]>([]);
  const [isManageOpen, setManageOpen] = useState(false);
  // where the pointer went down, so a rail drag that ends on the photo is not
  // mistaken for a click on it
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const showFallback = !world.iconSrc || imgError;

  // Up to 3 in-game screenshots for the photo stack.
  // A world folder normally has no `screenshots/` of its own (Minecraft writes
  // them to the instance root), so fall back to the instance's screenshot
  // folder and take the newest ones. If both are empty the stack is skipped
  // and the card shows the world icon plate instead.
  useEffect(() => {
    let cancelled = false;

    const pick = (list: ScreenshotInfo[]) =>
      [...list].sort((a, b) => b.time - a.time).slice(0, 3);

    const load = async () => {
      try {
        const own = await InstanceService.retrieveWorldScreenshots(
          world.dirPath
        );
        let list = own.status === "success" ? own.data || [] : [];
        if (list.length === 0) {
          const fromInstance = await InstanceService.retrieveScreenshotList(
            world.instanceId
          );
          list =
            fromInstance.status === "success" ? fromInstance.data || [] : [];
        }
        if (!cancelled) setScreenshots(pick(list));
      } catch {
        /* keep the icon plate */
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [world.dirPath, world.instanceId]);

  const hasShots = screenshots.length > 0;
  const isActive = state === "active";

  // Clicking the photo stack of the centred card jumps to that instance's
  // screenshot manager. On a side card the click only selects it, so the rail
  // keeps working the way it looks.
  const handleShotStackClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
      return;
    }
    if (!isActive) {
      onSelect();
      return;
    }
    router.push({
      pathname: `${getInstancesBasePath()}/details/[id]/screenshots`,
      query: { id: world.instanceId },
    });
  };

  return (
    <Box
      id={`card-rail-opt-${index}`}
      className={styles.card}
      data-state={state}
      role="option"
      aria-selected={state === "active"}
      aria-label={world.name}
      onClick={onSelect}
    >
      {/* the sleeve: a curved wedge that hugs the card's bottom-left corner,
          its inner edge sweeping down to the bottom-right. It is painted over
          the card, so the card reads as slid into it. */}
      <Box className={styles.sleeve} aria-hidden />

      {/* the card proper, sliding out of the sleeve at the bottom */}
      <Box className={styles.paper}>
        <Text className={styles.eyebrow} title={world.instanceName}>
          {world.instanceName}
        </Text>

        <Box className={styles.stageWrap}>
          {hasShots ? (
            <Box
              className={styles.shotStack}
              data-actionable={isActive}
              onPointerDown={(e) => {
                pointerStartRef.current = { x: e.clientX, y: e.clientY };
              }}
              onClick={handleShotStackClick}
            >
              {screenshots.map((shot, i) => (
                <Box
                  key={shot.filePath}
                  className={styles.shot}
                  data-depth={Math.min(i, 2)}
                  style={{ zIndex: screenshots.length - i }}
                >
                  <Image
                    className={styles.shotImg}
                    src={convertFileSrc(shot.filePath)}
                    alt={shot.fileName}
                    objectFit="cover"
                  />
                </Box>
              ))}
              <Box className={styles.shotHint} aria-hidden>
                <LuImages />
                <Text fontSize="xs" fontWeight="600">
                  {t("AccountsPage.worldSearch.viewScreenshots")}
                </Text>
              </Box>
            </Box>
          ) : (
            <Box className={styles.iconPlate}>
              {showFallback ? (
                <Box className={styles.iconFallback}>
                  <Text
                    fontSize="3xl"
                    fontWeight="bold"
                    color={`${primaryColor}.400`}
                  >
                    {world.name.slice(0, 1).toUpperCase()}
                  </Text>
                </Box>
              ) : (
                <Image
                  className={styles.icon}
                  src={world.iconSrc}
                  alt={world.name}
                  onError={() => setImgError(true)}
                />
              )}
            </Box>
          )}
        </Box>

        <Box className={styles.footer}>
          <Text className={styles.name} title={world.name}>
            {world.name}
          </Text>

          <Box className={styles.tags}>
            <Tag size="sm" colorScheme={primaryColor} variant="subtle">
              {t(`InstanceWorldsPage.worldList.gamemode.${world.gamemode}`)}
            </Tag>
            {world.difficulty && (
              <Tag size="sm" variant="outline">
                {t(
                  `InstanceWorldsPage.worldList.difficulty.${world.difficulty}`
                )}
              </Tag>
            )}
          </Box>

          <Text className={styles.meta}>
            {`${t("InstanceWorldsPage.worldList.lastPlayedAt")} ${formatRelativeTime(
              UNIXToISOString(world.lastPlayedAt),
              t
            )}`}
          </Text>
        </Box>
      </Box>

      <IconButton
        className={styles.settingsBtn}
        icon={<LuSettings2 />}
        aria-label="管理世界"
        variant="solid"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          setManageOpen(true);
        }}
      />

      <WorldManageModal
        world={world}
        isOpen={isManageOpen}
        onClose={() => setManageOpen(false)}
      />
    </Box>
  );
};

export default WorldCard;
