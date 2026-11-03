import {
  Box,
  Button,
  Center,
  Flex,
  HStack,
  Icon,
  IconButton,
  Image,
  Tag,
  Text,
  Tooltip,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuDownload,
  LuEarth,
  LuRefreshCcw,
  LuSearch,
  LuServer,
} from "react-icons/lu";
import Empty from "@/components/common/empty";
import LoadingSpinner from "@/components/common/loading-spinner";
import NavMenu from "@/components/common/nav-menu";
import { useGlobalData } from "@/contexts/global-data";
import { GetStateFlag } from "@/hooks/get-state";
import { GameClientResourceInfo } from "@/models/resource";
import styles from "@/styles/game-version-browser.module.css";
import { ISOToDate } from "@/utils/datetime";
import { formatByteSize } from "@/utils/string";
import { getGameVersionWikiLink } from "@/utils/wiki";

const PAGE_SIZE = 60;

const GAME_TYPE_ICONS: Record<string, string> = {
  release: "JEIcon_Release.png",
  snapshot: "JEIcon_Snapshot.png",
  old_beta: "StoneOldBeta.png",
  april_fools: "YellowGlazedTerracotta.png",
};

const GAME_TYPES = ["release", "snapshot", "april_fools", "old_beta"] as const;

type GameTypeFilter = "all" | (typeof GAME_TYPES)[number];

const NavLabel: React.FC<{ text: string; count: number }> = ({
  text,
  count,
}) => (
  <HStack spacing={1.5} align="center">
    <Text fontSize="sm" as="span">
      {text}
    </Text>
    <Box as="span" className={styles.navCount}>
      {count}
    </Box>
  </HStack>
);

interface GameVersionBrowserProps {
  /** A version was picked: open the install flow with it pre-selected. */
  onSelectVersion: (version: GameClientResourceInfo) => void;
  /** Open the dedicated server download modal. */
  onDownloadServer?: (version: GameClientResourceInfo) => void;
}

const GameVersionBrowser: React.FC<GameVersionBrowserProps> = ({
  onSelectVersion,
  onDownloadServer,
}) => {
  const { t } = useTranslation();
  const { getGameVersionList } = useGlobalData();

  const [versions, setVersions] = useState<GameClientResourceInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [gameType, setGameType] = useState<GameTypeFilter>("release");
  const [searchText, setSearchText] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [mounted, setMounted] = useState(false);

  // the version list comes from the Rust backend (`fetch_game_version_list`)
  const loadVersionList = useCallback(
    (force = false) => {
      setIsLoading(true);
      getGameVersionList(force)
        .then((data) => {
          if (data === GetStateFlag.Cancelled) return;
          setVersions(data || []);
        })
        .catch(() => setVersions([]))
        .finally(() => setIsLoading(false));
    },
    [getGameVersionList]
  );

  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      loadVersionList();
    }
  }, [mounted, loadVersionList]);

  // newest first
  const sortedVersions = useMemo(
    () =>
      [...versions].sort(
        (a, b) =>
          new Date(b.releaseTime).getTime() - new Date(a.releaseTime).getTime()
      ),
    [versions]
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    versions.forEach((v) =>
      map.set(v.gameType, (map.get(v.gameType) || 0) + 1)
    );
    return map;
  }, [versions]);

  const latestReleaseId = useMemo(
    () => sortedVersions.find((v) => v.gameType === "release")?.id,
    [sortedVersions]
  );

  const filteredVersions = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return sortedVersions.filter(
      (v) =>
        (gameType === "all" || v.gameType === gameType) &&
        (!keyword || v.id.toLowerCase().includes(keyword))
    );
  }, [sortedVersions, gameType, searchText]);

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [gameType, searchText]);

  const navItems = useMemo(
    () => [
      ...GAME_TYPES.map((type) => ({
        label: (
          <NavLabel
            text={t(`DownloadsPage.versionBrowser.${type}`)}
            count={counts.get(type) || 0}
          />
        ),
        value: type,
      })),
    ],
    [counts, t]
  );

  return (
    <Flex direction="column" h="100%" minH={0}>
      {/* secondary nav + search, sitting right under the primary nav */}
      <Flex className={styles.toolbar} align="center" flexShrink={0}>
        <NavMenu
          orientation="horizontal"
          className="sdcl-page-nav sdcl-page-nav--inline"
          size="sm"
          items={navItems}
          selectedKeys={[gameType]}
          onClick={(value) => setGameType(value as GameTypeFilter)}
        />

        <Box flex="1" />

        <Box as="label" className={styles.searchWrap}>
          <Icon as={LuSearch} boxSize={3.5} flexShrink={0} />
          <input
            className={styles.searchInput}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={t("DownloadsPage.versionBrowser.searchPlaceholder")}
            spellCheck={false}
          />
        </Box>

        <IconButton
          aria-label={t("General.refresh")}
          icon={<Icon as={LuRefreshCcw} boxSize={3.5} />}
          size="xs"
          variant="ghost"
          className={styles.toolIcon}
          onClick={() => loadVersionList(true)}
          isLoading={isLoading}
        />

        <Button
          size="sm"
          variant="ghost"
          className={styles.ghostBtn}
          leftIcon={<Icon as={LuDownload} boxSize={4} />}
          data-frog-target="game-install-latest"
          isDisabled={!latestReleaseId}
          onClick={() => {
            const v = sortedVersions.find((x) => x.id === latestReleaseId);
            if (v) onSelectVersion(v);
          }}
        >
          {t("DownloadsPage.versionBrowser.installLatest")}
        </Button>

        {onDownloadServer && (
          <Button
            size="sm"
            variant="ghost"
            className={styles.ghostBtn}
            leftIcon={<Icon as={LuServer} boxSize={4} />}
            onClick={() => {
              const v = sortedVersions.find((x) => x.id === latestReleaseId);
              if (v) onDownloadServer?.(v);
            }}
          >
            {t("DownloadsPage.game.server.title")}
          </Button>
        )}
      </Flex>

      <Box flex="1" minH={0} className={styles.scrollArea} pr={2}>
        {isLoading ? (
          <LoadingSpinner centered size={16} color="var(--sdcl-accent)" />
        ) : filteredVersions.length === 0 ? (
          <Center py={16}>
            <Empty
              withIcon={false}
              description={
                versions.length === 0
                  ? t("DownloadsPage.versionBrowser.emptyAll")
                  : t("DownloadsPage.versionBrowser.empty")
              }
              className={styles.empty}
            />
          </Center>
        ) : (
          <>
            <Box className={styles.grid}>
              {filteredVersions.slice(0, visible).map((version) => (
                <Flex
                  key={version.id}
                  className={styles.card}
                  data-type={version.gameType}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectVersion(version)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectVersion(version);
                    }
                  }}
                >
                  <HStack
                    justify="space-between"
                    align="flex-start"
                    spacing={2}
                    w="100%"
                  >
                    <HStack spacing={2.5} minW={0} flex="1">
                      <Image
                        src={`/images/icons/${
                          GAME_TYPE_ICONS[version.gameType] ||
                          GAME_TYPE_ICONS.release
                        }`}
                        alt={version.gameType}
                        boxSize="26px"
                        borderRadius="4px"
                        flexShrink={0}
                      />
                      <HStack spacing={1.5} minW={0} align="center">
                        <Text className={styles.versionId} noOfLines={1}>
                          {version.id}
                        </Text>
                        {version.id === latestReleaseId && (
                          <Box as="span" className={styles.latest}>
                            {t("DownloadsPage.versionBrowser.latest")}
                          </Box>
                        )}
                      </HStack>
                    </HStack>

                    <Tooltip
                      label={t("DownloadsPage.versionBrowser.install")}
                      placement="top"
                      hasArrow
                    >
                      <IconButton
                        aria-label={t("DownloadsPage.versionBrowser.install")}
                        icon={<Icon as={LuDownload} boxSize={3.5} />}
                        size="xs"
                        variant="ghost"
                        className={styles.installIcon}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectVersion(version);
                        }}
                      />
                    </Tooltip>
                  </HStack>

                  <HStack
                    className={styles.cardMeta}
                    spacing={2}
                    justify="space-between"
                  >
                    <HStack spacing={1.5} minW={0}>
                      <Tag
                        className={`tag-xs ${styles.typeTag}`}
                        data-type={version.gameType}
                      >
                        {t(`GameVersionSelector.${version.gameType}`)}
                      </Tag>
                      <Text className={styles.releaseDate} noOfLines={1}>
                        {ISOToDate(version.releaseTime)}
                      </Text>
                      {version.size != null && version.size > 0 && (
                        <Text className={styles.sizeText} noOfLines={1}>
                          {formatByteSize(version.size)}
                        </Text>
                      )}
                    </HStack>

                    <Tooltip
                      label={t("General.viewOnWiki")}
                      placement="top"
                      hasArrow
                    >
                      <IconButton
                        aria-label={t("General.viewOnWiki")}
                        icon={<Icon as={LuEarth} boxSize={3.5} />}
                        size="xs"
                        variant="ghost"
                        className={styles.iconBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          openUrl(getGameVersionWikiLink(version.id));
                        }}
                      />
                    </Tooltip>
                  </HStack>
                </Flex>
              ))}
            </Box>

            {filteredVersions.length > visible && (
              <Center py={4}>
                <Button
                  size="sm"
                  variant="ghost"
                  className={styles.ghostBtn}
                  onClick={() => setVisible((v) => v + PAGE_SIZE)}
                >
                  {t("DownloadsPage.versionBrowser.showMore", {
                    remaining: filteredVersions.length - visible,
                  })}
                </Button>
              </Center>
            )}
          </>
        )}
      </Box>
    </Flex>
  );
};

export default GameVersionBrowser;
