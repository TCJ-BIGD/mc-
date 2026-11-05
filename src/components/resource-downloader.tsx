import type { ResponsiveValue } from "@chakra-ui/react";
import {
  Avatar,
  Box,
  Button,
  Grid,
  HStack,
  Icon,
  Input,
  Menu,
  MenuButton,
  MenuItemOption,
  MenuList,
  MenuOptionGroup,
  Tag,
  Text,
  VStack,
  useDisclosure,
} from "@chakra-ui/react";
import { join } from "@tauri-apps/api/path";
import { useRouter } from "next/router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  LuChevronDown,
  LuCloudOff,
  LuDownload,
  LuGlobe,
  LuUpload,
  LuUserRoundPen,
} from "react-icons/lu";
import Empty from "@/components/common/empty";
import LoadingSpinner from "@/components/common/loading-spinner";
import { OptionItemProps } from "@/components/common/option-item";
import { VirtualOptionItemGroup } from "@/components/common/option-item-virtual";
import DownloadDestinationModal from "@/components/modals/download-destination-modal";
import DownloadSpecificResourceModal from "@/components/modals/download-specific-resource-modal";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { useToast } from "@/contexts/toast";
import { InstanceSubdirType, ModLoaderType } from "@/enums/instance";
import {
  OtherResourceSource,
  OtherResourceType,
  datapackTagList,
  modTagList,
  modpackTagList,
  resourcePackTagList,
  shaderPackTagList,
  sortByLists,
  worldTagList,
} from "@/enums/resource";
import { GetStateFlag } from "@/hooks/get-state";
import { InstanceSummary } from "@/models/instance/misc";
import { GameClientResourceInfo, OtherResourceInfo } from "@/models/resource";
import { TaskTypeEnums } from "@/models/task";
import { InstanceService } from "@/services/instance";
import { ResourceService } from "@/services/resource";
import { TaskService } from "@/services/task";
import { ISOToDate } from "@/utils/datetime";
import { getResourceCompatibleModLoader, translateTag } from "@/utils/resource";
import { formatDisplayCount, sanitizeFileName } from "@/utils/string";

interface ResourceDownloaderProps {
  resourceType: OtherResourceType;
  initialSearchQuery?: string;
  initialDownloadSource?: OtherResourceSource;
  curInstance?: InstanceSummary;
  displayInModal?: boolean;
  /** When true, clicking a resource starts the download immediately instead of
   *  opening the detail modal. Used by the downloads page (no-popup flow). */
  instantDownload?: boolean;
}

interface ResourceDownloaderMenuProps {
  label: string;
  displayText: string;
  onChange: (value: string) => void;
  defaultValue: string;
  options: React.ReactNode;
  value: string;
  width?: ResponsiveValue<number | string>;
}

interface ResourceDownloaderListProps {
  list: OtherResourceInfo[];
  curInstance?: InstanceSummary;
  hasMore: boolean;
  loadMore: () => void;
  instantDownload?: boolean;
  /** Current page filters, used to pick a sensible default file. */
  gameVersion?: string;
  modLoader?: string;
  /** 全局下载页（无实例上下文）下载前询问保存位置，返回选中的目录绝对路径。 */
  pickDestination: (
    dirType: InstanceSubdirType,
    resourceType: OtherResourceType,
    fileName: string
  ) => Promise<string | null>;
}

const tagLists: Record<string, any> = {
  mod: modTagList,
  world: worldTagList,
  resourcepack: resourcePackTagList,
  shader: shaderPackTagList,
  modpack: modpackTagList,
  datapack: datapackTagList,
};

const downloadSourceLists: Record<string, OtherResourceSource[]> = {
  mod: [OtherResourceSource.Modrinth, OtherResourceSource.CurseForge],
  world: [OtherResourceSource.CurseForge],
  resourcepack: [OtherResourceSource.Modrinth, OtherResourceSource.CurseForge],
  shader: [OtherResourceSource.Modrinth, OtherResourceSource.CurseForge],
  modpack: [OtherResourceSource.Modrinth, OtherResourceSource.CurseForge],
  datapack: [OtherResourceSource.Modrinth, OtherResourceSource.CurseForge],
};

// 只有模组 / 整合包按加载器筛选才有意义
const MOD_LOADER_FILTER_TYPES: string[] = [
  OtherResourceType.Mod,
  OtherResourceType.ModPack,
];

// 与 ModLoaderType 同名，后端再按下载源映射成各自的筛选参数
const modLoaderFilterList: string[] = ["Forge", "Fabric", "NeoForge", "Quilt"];

// 实例已装的加载器 → 筛选值（LegacyForge 归到 Forge，Cleanroom/LiteLoader 不筛）
const cvtInstanceLoaderToFilter = (loaderType?: ModLoaderType): string => {
  switch (loaderType) {
    case ModLoaderType.Forge:
    case ModLoaderType.LegacyForge:
      return "Forge";
    case ModLoaderType.Fabric:
      return "Fabric";
    case ModLoaderType.NeoForge:
      return "NeoForge";
    case ModLoaderType.Quilt:
      return "Quilt";
    default:
      return "All";
  }
};

const ResourceDownloaderMenu: React.FC<ResourceDownloaderMenuProps> = ({
  label,
  displayText,
  onChange,
  defaultValue,
  options,
  value,
  width = { base: 28 },
}) => {
  return (
    <HStack>
      <Text>{label}</Text>
      <Menu>
        <MenuButton
          as={Button}
          size="xs"
          w={width}
          variant="outline"
          fontSize="xs"
          textAlign="left"
          rightIcon={<LuChevronDown />}
        >
          <Text className="ellipsis-text" maxW={width}>
            {displayText}
          </Text>
        </MenuButton>
        <MenuList maxH="40vh" minW={width} overflow="auto">
          <MenuOptionGroup
            defaultValue={defaultValue}
            value={value}
            type="radio"
            onChange={(value) => {
              onChange(value as string);
            }}
          >
            {options}
          </MenuOptionGroup>
        </MenuList>
      </Menu>
    </HStack>
  );
};

const ResourceDownloaderList: React.FC<ResourceDownloaderListProps> = ({
  list,
  curInstance,
  hasMore,
  loadMore,
  instantDownload = false,
  gameVersion = "All",
  modLoader = "All",
  pickDestination,
}) => {
  const { config } = useLauncherConfig();
  const { t } = useTranslation();
  const primaryColor = config.appearance.theme.primaryColor;
  const showZhTrans =
    config.general.general.language === "zh-Hans" &&
    config.general.functionality.resourceTranslation;
  const toast = useToast();

  const [selectedItem, setSelectedItem] = useState<OtherResourceInfo | null>(
    null
  );
  const { isOpen, onOpen, onClose } = useDisclosure();

  // When `instantDownload` is set, skip the detail modal and start the download
  // right away: fetch the version packs, pick the latest stable file, and drop
  // it into the system download dir (or the current instance's subdir).
  const handleInstantDownload = useCallback(
    async (item: OtherResourceInfo) => {
      const isModpack = item.type === OtherResourceType.ModPack;
      if (!item.id || !item.source) {
        toast({ title: t("General.error"), status: "error" });
        return;
      }
      const resourceTypeToDirType: Record<string, InstanceSubdirType> = {
        mod: InstanceSubdirType.Mods,
        world: InstanceSubdirType.Saves,
        resourcepack: InstanceSubdirType.ResourcePacks,
        shader: InstanceSubdirType.ShaderPacks,
        datapack: InstanceSubdirType.Saves,
      };
      const dirType =
        resourceTypeToDirType[item.type] ?? InstanceSubdirType.Root;

      const packsRes = await ResourceService.fetchResourceVersionPacks(
        item.id,
        modLoader === "All" ? "All" : (modLoader as ModLoaderType),
        [gameVersion],
        item.source as OtherResourceSource,
        item.type
      );
      if (packsRes.status !== "success") {
        toast({
          title: packsRes.message,
          description: packsRes.details,
          status: "error",
        });
        return;
      }
      if (packsRes.data.length === 0) {
        toast({ title: t("General.error"), status: "error" });
        return;
      }

      const isMod =
        item.type === OtherResourceType.Mod && !item.tags.includes("datapack");
      const curLoaderType = curInstance?.modLoader?.loaderType;
      const compatibleLoader = curLoaderType
        ? getResourceCompatibleModLoader(curLoaderType)
        : undefined;
      const allFiles = packsRes.data.flatMap((p) => p.items);
      const hasStable = allFiles.some(
        (f) => f.releaseType === "release" || f.releaseType === "beta"
      );
      let candidates = hasStable
        ? allFiles.filter(
            (f) => f.releaseType === "release" || f.releaseType === "beta"
          )
        : allFiles;
      if (isMod && compatibleLoader) {
        const filtered = candidates.filter(
          (f) =>
            f.loader &&
            f.loader.toLowerCase() === compatibleLoader.toLowerCase()
        );
        if (filtered.length) candidates = filtered;
      }
      candidates = [...candidates].sort(
        (a, b) =>
          new Date(b.fileDate).getTime() - new Date(a.fileDate).getTime()
      );
      const chosen = candidates[0];
      if (!chosen) {
        toast({ title: t("General.error"), status: "error" });
        return;
      }

      const addPrefix =
        config.general.general.language === "zh-Hans" &&
        config.general.functionality.translatedFilenamePrefix;
      const fileName = sanitizeFileName(
        addPrefix && item.translatedName
          ? `[${item.translatedName}] ${chosen.fileName}`
          : chosen.fileName
      );

      let dest: string;
      if (curInstance) {
        const r = await InstanceService.retrieveInstanceSubdirPath(
          curInstance.id,
          dirType
        );
        if (r.status !== "success") {
          toast({ title: r.message, description: r.details, status: "error" });
          return;
        }
        dest = await join(r.data, fileName);
      } else {
        // 全局下载页：先询问保存位置（实例目录或自定义文件夹，可新建）
        const dir = await pickDestination(dirType, item.type, fileName);
        if (!dir) return; // 用户取消
        dest = await join(dir, fileName);
      }

      const taskGroup = isModpack ? "modpack-wo-install" : item.type;
      TaskService.scheduleProgressiveTaskGroup(taskGroup, [
        {
          src: chosen.downloadUrl,
          dest,
          sha1: chosen.sha1,
          taskType: TaskTypeEnums.Download,
        },
      ]);
    },
    [curInstance, gameVersion, modLoader, config, toast, t, pickDestination]
  );

  const buildOptionItems = (item: OtherResourceInfo): OptionItemProps => ({
    title: (
      <Text fontSize="xs-sm" className="ellipsis-text">
        {showZhTrans && item.translatedName
          ? `${item.translatedName} | ${item.name}`
          : item.name}
      </Text>
    ),
    titleExtra: (
      <HStack spacing={1} flex="0 0 auto">
        {(() => {
          const translatedTags = item.tags
            .map((t) => translateTag(t, item.type, item.source))
            .filter((t) => t);

          const visibleTags = translatedTags.slice(0, 3);
          const extraCount = translatedTags.length - visibleTags.length;

          return (
            <>
              {visibleTags.map((t, index) => (
                <Tag key={index} colorScheme={primaryColor} className="tag-xs">
                  {t}
                </Tag>
              ))}
              {extraCount > 0 && (
                <Tag
                  colorScheme={primaryColor}
                  className="tag-xs"
                  variant="outline"
                >
                  +{extraCount}
                </Tag>
              )}
            </>
          );
        })()}
      </HStack>
    ),
    titleLineWrap: false,
    description: (
      <VStack
        fontSize="xs"
        className="secondary-text"
        spacing={1}
        align="flex-start"
        w="100%"
        mt={0.5}
      >
        <Text overflow="hidden" className="ellipsis-text">
          {(showZhTrans && item.translatedDescription) || item.description}
        </Text>
        <Grid
          templateColumns="repeat(4, 1fr)"
          w={{ base: "lg", lg: "xl", xl: "xl" }}
          maxW="100%"
        >
          <HStack spacing={1}>
            <LuUpload />
            <Text>{ISOToDate(item.lastUpdated)}</Text>
          </HStack>
          <HStack spacing={1}>
            <LuDownload />
            <Text>{formatDisplayCount(item.downloads)}</Text>
          </HStack>
          {item.source && (
            <HStack spacing={1}>
              <LuGlobe />
              <Text>{item.source}</Text>
            </HStack>
          )}
          {item.author && (
            <HStack spacing={1}>
              <LuUserRoundPen />
              <Text>{item.author}</Text>
            </HStack>
          )}
        </Grid>
      </VStack>
    ),
    prefixElement: (
      <Avatar
        src={item.iconSrc}
        name={item.name}
        boxSize="42px"
        borderRadius="4px"
      />
    ),
    children: <></>,
    isFullClickZone: true,
    onClick: instantDownload
      ? () => handleInstantDownload(item)
      : () => {
          setSelectedItem(item);
          onOpen();
        },
    fontWeight: 400,
  });

  return (
    <>
      {list.length > 0 ? (
        <VirtualOptionItemGroup
          h="100%"
          items={list.map(buildOptionItems)}
          useInfiniteScroll
          hasMore={hasMore}
          loadMore={loadMore}
        />
      ) : (
        <Empty withIcon={false} size="sm" />
      )}
      {!instantDownload && selectedItem && (
        <DownloadSpecificResourceModal
          key={selectedItem.id}
          isOpen={isOpen}
          onClose={onClose}
          resource={selectedItem}
          {...(selectedItem.type !== OtherResourceType.ModPack && {
            curInstanceMajorVersion: curInstance?.majorVersion,
            curInstanceVersion: curInstance?.version,
          })}
          {...(selectedItem.type === OtherResourceType.Mod &&
            curInstance?.modLoader.loaderType !== ModLoaderType.Unknown && {
              curInstanceModLoader: curInstance?.modLoader.loaderType,
            })}
        />
      )}
    </>
  );
};

const ResourceDownloader: React.FC<ResourceDownloaderProps> = ({
  resourceType,
  initialSearchQuery = "",
  initialDownloadSource = OtherResourceSource.Modrinth,
  curInstance,
  displayInModal = true,
  instantDownload = false,
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;
  const toast = useToast();
  const { getGameVersionList, getInstanceList } = useGlobalData();

  // 下载保存位置选择器：全局下载页（无实例上下文）下载前询问存放地点
  const [destModal, setDestModal] = useState<{
    open: boolean;
    dirType: InstanceSubdirType;
    resourceType: OtherResourceType;
    fileName: string;
  }>({
    open: false,
    dirType: InstanceSubdirType.Root,
    resourceType: OtherResourceType.Mod,
    fileName: "",
  });
  const destResolverRef = useRef<((dir: string | null) => void) | null>(null);

  const pickDestination = useCallback(
    (
      dirType: InstanceSubdirType,
      resourceType: OtherResourceType,
      fileName: string
    ) =>
      new Promise<string | null>((resolve) => {
        destResolverRef.current = resolve;
        setDestModal({ open: true, dirType, resourceType, fileName });
      }),
    []
  );

  const [gameVersionList, setGameVersionList] = useState<string[]>([]);

  const [resourceList, setResourceList] = useState<OtherResourceInfo[]>([]);
  const [isLoadingResourceList, setIsLoadingResourceList] =
    useState<boolean>(false);
  // 请求失败时保留错误态：toast 一闪而过，列表区需要给出可操作的出口
  const [listError, setListError] = useState<{ details?: string } | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [pageSize, setPageSize] = useState<number>(20);

  const [searchQuery, setSearchQuery] = useState<string>(initialSearchQuery);
  const [gameVersion, setGameVersion] = useState<string>("");
  const [selectedTag, setSelectedTag] = useState<string>("All");
  // 加载器筛选只对模组 / 整合包有意义，其余资源类型不显示该下拉
  const [modLoader, setModLoader] = useState<string>("All");
  const [sortBy, setSortBy] = useState<string>(
    initialDownloadSource === OtherResourceSource.CurseForge
      ? "Popularity"
      : "relevance"
  );
  const [downloadSource, setDownloadSource] = useState<OtherResourceSource>(
    initialDownloadSource
  );

  const searchQueryRef = useRef(searchQuery);
  const pageRef = useRef(0);
  // 网络失败时自动换源只做一次，避免两个源来回弹跳
  const sourceFallbackTriedRef = useRef(false);
  // handleFetchResourceListByName 必须保持引用稳定（否则会触发重取死循环），
  // 所以把最新的源/类型/t 放在 ref 里读取，而不是进依赖数组
  const latestRef = useRef({ downloadSource, resourceType, t });
  latestRef.current = { downloadSource, resourceType, t };

  const tagList = (tagLists[resourceType] || modpackTagList)[downloadSource];
  const sortByList = sortByLists[downloadSource];

  const menuWidths = useMemo(
    () => ({
      loader: { base: 20, lg: 24, xl: 28 },
      tag: displayInModal ? { base: 28, lg: 32 } : { base: 20, lg: 28, xl: 32 },
      version: { base: 20, lg: 28 },
      source: displayInModal
        ? { base: 28, lg: 32 }
        : { base: 16, lg: 28, xl: 32 },
      sortBy: displayInModal
        ? { base: 24, lg: 28 }
        : { base: 16, lg: 24, xl: 28 },
    }),
    [displayInModal]
  );

  const onDownloadSourceChange = (e: string) => {
    setDownloadSource(e as OtherResourceSource);
    setSelectedTag("All");
    setSortBy(e === "CurseForge" ? "Popularity" : "relevance");
  };

  const handleFetchResourceListByName = useCallback(
    async (
      resourceType: string,
      searchQuery: string,
      gameVersion: string,
      selectedTag: string,
      sortBy: string,
      downloadSource: string,
      page: number,
      pageSize: number,
      modLoader: string = "All",
      isLoadMore: boolean = false
    ) => {
      if (page === 0) setIsLoadingResourceList(true);

      ResourceService.fetchResourceListByName(
        resourceType,
        searchQuery,
        gameVersion,
        selectedTag,
        sortBy,
        downloadSource,
        page,
        pageSize,
        modLoader
      )
        .then((response) => {
          if (response.status === "success") {
            setListError(null);
            sourceFallbackTriedRef.current = false;
            const resourceData = response.data.list;
            if (!isLoadMore) {
              setResourceList(resourceData);
            } else {
              setResourceList((prevList) => [...prevList, ...resourceData]);
            }
            setHasMore(response.data.total > (page + 1) * pageSize);
          } else {
            setResourceList([]);

            // 当前下载源连不上时，自动换到另一个源再试一次
            // （CurseForge 在部分网络下会被完全阻断，Modrinth 通常可直连）
            const {
              downloadSource: curSource,
              resourceType: curType,
              t: translate,
            } = latestRef.current;
            const otherSource =
              curSource === OtherResourceSource.CurseForge
                ? OtherResourceSource.Modrinth
                : OtherResourceSource.CurseForge;
            const canFallback = (downloadSourceLists[curType] || []).includes(
              otherSource
            );

            if (!sourceFallbackTriedRef.current && canFallback) {
              sourceFallbackTriedRef.current = true;
              setListError(null);
              setSelectedTag("All");
              setSortBy(
                otherSource === OtherResourceSource.CurseForge
                  ? "Popularity"
                  : "relevance"
              );
              setDownloadSource(otherSource);
              toast({
                title: translate("ResourceDownloader.toast.switchedSource", {
                  from: curSource,
                  to: otherSource,
                }),
                status: "warning",
              });
              return;
            }

            setListError({ details: response.details });
            toast({
              title: response.message,
              description: response.details,
              status: "error",
            });
          }
        })
        .finally(() => {
          setIsLoadingResourceList(false);
        });
    },
    [toast]
  );

  const loadMore = () => {
    if (!hasMore || !gameVersion) return;
    const currentPage = pageRef.current;
    handleFetchResourceListByName(
      resourceType,
      searchQueryRef.current,
      gameVersion,
      selectedTag,
      sortBy,
      downloadSource,
      currentPage + 1,
      pageSize,
      modLoader,
      true
    );
    pageRef.current += 1;
  };

  const reFetchResourceList = useCallback(() => {
    if (!gameVersion) return;
    pageRef.current = 0;

    handleFetchResourceListByName(
      resourceType,
      searchQueryRef.current, // useRef to avoid unnecessary re-fetch
      gameVersion,
      selectedTag,
      sortBy,
      downloadSource,
      0,
      pageSize,
      modLoader
    );
  }, [
    handleFetchResourceListByName,
    resourceType,
    gameVersion,
    selectedTag,
    sortBy,
    downloadSource,
    pageSize,
    modLoader,
  ]);

  useEffect(() => {
    getGameVersionList().then((list) => {
      if (list && list !== GetStateFlag.Cancelled) {
        const versionList = list
          .filter(
            (version: GameClientResourceInfo) => version.gameType === "release"
          )
          .map((version: GameClientResourceInfo) => version.id);
        setGameVersionList(["All", ...versionList]);
      } else {
        setGameVersionList([]);
      }
    });
  }, [getGameVersionList]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);

  useEffect(() => {
    reFetchResourceList();
  }, [reFetchResourceList]);

  useEffect(() => {
    const initialVersion = curInstance?.version || "All";
    if (
      gameVersionList.length > 0 &&
      gameVersionList.includes(initialVersion)
    ) {
      setGameVersion(initialVersion);
    } else {
      setGameVersion("All");
    }
  }, [curInstance?.version, gameVersionList]);

  // 从实例页面（模组/整合包下载按钮）进来时，默认按该实例已装的加载器筛选
  useEffect(() => {
    setModLoader(cvtInstanceLoaderToFilter(curInstance?.modLoader?.loaderType));
  }, [curInstance?.modLoader?.loaderType]);

  useEffect(() => {
    if (
      resourceType &&
      !(downloadSourceLists[resourceType] || []).includes(downloadSource)
    ) {
      onDownloadSourceChange(
        (downloadSourceLists[resourceType] || [OtherResourceSource.Modrinth])[0]
      );
    }
    setSelectedTag("All");
    if (!MOD_LOADER_FILTER_TYPES.includes(resourceType)) setModLoader("All");
  }, [resourceType, downloadSource]);

  // 当前源不可达时，错误态里可以一键切到另一个可用源
  const alternativeSource = [
    OtherResourceSource.CurseForge,
    OtherResourceSource.Modrinth,
  ]
    .filter((source) => source !== downloadSource)
    .find((source) =>
      (downloadSourceLists[resourceType] || []).includes(source)
    );

  const renderTagMenuOptions = () => {
    if (typeof tagList === "object" && tagList !== null) {
      return Object.entries(tagList).flatMap(([group, tags]) => [
        group === "All" || resourceType === OtherResourceType.Mod ? (
          <MenuItemOption key={`group-${group}`} value={group} fontSize="xs">
            {t(
              `ResourceDownloader.${resourceType}TagList.${downloadSource}.${group}`
            ) || group}
          </MenuItemOption>
        ) : (
          <MenuItemOption
            key={`group-${group}`}
            isDisabled
            fontWeight="bold"
            color="gray.500"
            fontSize="xs"
            cursor="default"
            _disabled={{ bg: "transparent", cursor: "default" }}
          >
            {t(
              `ResourceDownloader.${resourceType}TagList.${downloadSource}.${group}`
            ) || group}
          </MenuItemOption>
        ),
        ...(Array.isArray(tags)
          ? tags
              .filter((item) => item !== "All")
              .map((item) => (
                <MenuItemOption
                  key={`tag-${group}-${item}`}
                  value={item}
                  fontSize="xs"
                  pl={6}
                >
                  {t(
                    `ResourceDownloader.${resourceType}TagList.${downloadSource}.${item}`
                  ) || item}
                </MenuItemOption>
              ))
          : []),
      ]);
    }
    return [];
  };

  return (
    <VStack fontSize="xs" h="100%">
      <HStack gap={3} flexWrap="wrap" rowGap={2}>
        {MOD_LOADER_FILTER_TYPES.includes(resourceType) && (
          <ResourceDownloaderMenu
            label={t("ResourceDownloader.label.modLoader")}
            displayText={
              modLoader === "All"
                ? t("ResourceDownloader.versionList.All")
                : modLoader
            }
            onChange={setModLoader}
            value={modLoader}
            defaultValue={"All"}
            options={[
              <MenuItemOption key="all" value="All" fontSize="xs">
                {t("ResourceDownloader.versionList.All")}
              </MenuItemOption>,
              ...modLoaderFilterList.map((item) => (
                <MenuItemOption key={item} value={item} fontSize="xs">
                  {item}
                </MenuItemOption>
              )),
            ]}
            width={menuWidths.loader}
          />
        )}

        <ResourceDownloaderMenu
          label={t("ResourceDownloader.label.tag")}
          displayText={t(
            `ResourceDownloader.${resourceType}TagList.${downloadSource}.${selectedTag}`
          )}
          onChange={setSelectedTag}
          value={selectedTag}
          defaultValue={"All"}
          options={renderTagMenuOptions()}
          width={menuWidths.tag}
        />

        <ResourceDownloaderMenu
          label={t("ResourceDownloader.label.gameVer")}
          displayText={
            gameVersion === "All"
              ? t("ResourceDownloader.versionList.All")
              : gameVersion
          }
          onChange={setGameVersion}
          value={gameVersion}
          defaultValue={"All"}
          options={
            gameVersionList ? (
              gameVersionList.map((item, index) => (
                <MenuItemOption key={index} value={item} fontSize="xs">
                  {item === "All"
                    ? t("ResourceDownloader.versionList.All")
                    : item}
                </MenuItemOption>
              ))
            ) : (
              <MenuItemOption isDisabled px={0}>
                <LoadingSpinner size={8} />
              </MenuItemOption>
            )
          }
          width={menuWidths.version}
        />

        <ResourceDownloaderMenu
          label={t("ResourceDownloader.label.source")}
          displayText={downloadSource}
          onChange={onDownloadSourceChange}
          value={downloadSource}
          defaultValue={OtherResourceSource.Modrinth}
          options={downloadSourceLists[resourceType].map((item, index) => (
            <MenuItemOption key={index} value={item} fontSize="xs">
              {item}
            </MenuItemOption>
          ))}
          width={menuWidths.source}
        />

        <ResourceDownloaderMenu
          label={t("ResourceDownloader.label.sortBy")}
          displayText={t(
            `ResourceDownloader.sortByList.${downloadSource}.${sortBy}`
          )}
          onChange={setSortBy}
          value={sortBy}
          defaultValue={
            downloadSource === OtherResourceSource.CurseForge
              ? "Popularity"
              : "relevance"
          }
          options={sortByList.map((item, index) => (
            <MenuItemOption key={index} value={item} fontSize="xs">
              {t(`ResourceDownloader.sortByList.${downloadSource}.${item}`)}
            </MenuItemOption>
          ))}
          width={menuWidths.sortBy}
        />
      </HStack>

      <HStack gap={3}>
        <Text whiteSpace="nowrap">{t("ResourceDownloader.label.name")}</Text>
        <Input
          data-frog-target="resource-search"
          data-frog-label={t("ResourceDownloader.label.name")}
          placeholder={t("ResourceDownloader.label.name")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          focusBorderColor={`${primaryColor}.500`}
          size="xs"
          w={72}
          onKeyDown={(e) => {
            if (e.key === "Enter") reFetchResourceList();
          }}
        />
        <Button
          colorScheme={primaryColor}
          size="xs"
          onClick={reFetchResourceList}
          px={5}
        >
          {t("ResourceDownloader.button.search")}
        </Button>
      </HStack>

      <Box flexGrow={1} w="100%" overflowX="hidden">
        {isLoadingResourceList ? (
          <VStack mt={8}>
            <LoadingSpinner size={16} color="gray" />
          </VStack>
        ) : listError ? (
          <VStack mt={10} spacing={3} px={4} textAlign="center">
            <Icon as={LuCloudOff} boxSize={8} color="var(--sdcl-ink-300)" />
            <VStack spacing={1}>
              <Text fontSize="sm" fontWeight="semibold">
                {t("ResourceDownloader.error.title", {
                  source: downloadSource,
                })}
              </Text>
              <Text fontSize="xs" className="secondary-text">
                {listError.details || t("ResourceDownloader.error.description")}
              </Text>
            </VStack>
            <HStack spacing={2} flexWrap="wrap" justify="center">
              <Button size="xs" variant="outline" onClick={reFetchResourceList}>
                {t("ResourceDownloader.button.retry")}
              </Button>
              {alternativeSource && (
                <Button
                  size="xs"
                  colorScheme={primaryColor}
                  onClick={() => onDownloadSourceChange(alternativeSource)}
                >
                  {t("ResourceDownloader.button.switchSource", {
                    source: alternativeSource,
                  })}
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => router.push("/settings/download")}
              >
                {t("ResourceDownloader.button.networkSettings")}
              </Button>
            </HStack>
          </VStack>
        ) : (
          <ResourceDownloaderList
            list={resourceList}
            curInstance={curInstance}
            hasMore={hasMore}
            loadMore={loadMore}
            instantDownload={instantDownload}
            gameVersion={gameVersion}
            modLoader={modLoader}
            pickDestination={pickDestination}
          />
        )}
      </Box>

      <DownloadDestinationModal
        isOpen={destModal.open}
        dirType={destModal.dirType}
        resourceType={destModal.resourceType}
        fileName={destModal.fileName}
        instances={getInstanceList() || []}
        onClose={() => {
          setDestModal((m) => ({ ...m, open: false }));
          destResolverRef.current?.(null);
        }}
        onConfirm={(dir) => {
          setDestModal((m) => ({ ...m, open: false }));
          destResolverRef.current?.(dir);
        }}
      />
    </VStack>
  );
};

export default ResourceDownloader;
