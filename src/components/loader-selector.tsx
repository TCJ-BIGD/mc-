import {
  Button,
  Center,
  HStack,
  Image,
  Radio,
  RadioGroup,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuRotateCcw } from "react-icons/lu";
import Empty from "@/components/common/empty";
import LoadingSpinner from "@/components/common/loading-spinner";
import {
  OptionItemProps,
  VirtualOptionItemGroup,
} from "@/components/common/option-item-virtual";
import { Section } from "@/components/common/section";
import SelectableCard, {
  SelectableCardProps,
} from "@/components/common/selectable-card";
import { useLauncherConfig } from "@/contexts/config";
import { useToast } from "@/contexts/toast";
import { ModLoaderType } from "@/enums/instance";
import {
  GameClientResourceInfo,
  ModLoaderResourceInfo,
  OptiFineResourceInfo,
  defaultModLoaderResourceInfo,
} from "@/models/resource";
import { InvokeResponse } from "@/models/response";
import { ResourceService } from "@/services/resource";
import { ISOToDatetime } from "@/utils/datetime";

/** The spinner must never outlive a stalled IPC call. */
const LOAD_TIMEOUT_MS = 15000;
/** Re-selecting a loader within a minute should not refetch the same list. */
const CACHE_TTL_MS = 60000;

type LoaderVersionData = ModLoaderResourceInfo[] | OptiFineResourceInfo[];

export const modLoaderTypes: ModLoaderType[] = [
  ModLoaderType.Forge,
  ModLoaderType.Cleanroom,
  ModLoaderType.Fabric,
  ModLoaderType.NeoForge,
  ModLoaderType.Quilt,
];

export const modLoaderTypesToIcon: Record<string, string> = {
  Unknown: "",
  Fabric: "Fabric.png",
  Forge: "Forge.png",
  Cleanroom: "Cleanroom.png",
  NeoForge: "NeoForge.png",
  Quilt: "Quilt.png",
};

interface LoaderSelectorProps {
  selectedGameVersion: GameClientResourceInfo;
  selectedModLoader: ModLoaderResourceInfo;
  onSelectModLoader: (v: ModLoaderResourceInfo) => void;
  selectedOptiFine?: OptiFineResourceInfo | undefined;
  onSelectOptiFine?: (v: OptiFineResourceInfo | undefined) => void;
  mode?: "all" | "optifine";
}

export const LoaderSelector: React.FC<LoaderSelectorProps> = ({
  selectedGameVersion,
  selectedModLoader,
  onSelectModLoader,
  selectedOptiFine,
  onSelectOptiFine,
  mode = "all",
  ...props
}) => {
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const toast = useToast();
  const primaryColor = config.appearance.theme.primaryColor;
  const [versionList, setVersionList] = useState<OptionItemProps[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<ModLoaderType | "OptiFine">(
    ModLoaderType.Unknown
  );
  const [selectedId, setSelectedId] = useState("");

  const selectableCardListRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cacheRef = useRef(
    new Map<string, { data: LoaderVersionData; ts: number }>()
  );

  useEffect(() => {
    if (mode === "optifine") {
      setSelectedType("OptiFine");
      setSelectedId(selectedOptiFine?.filename || "");
      return;
    }
    const externalType = selectedModLoader.loaderType;
    if (
      externalType !== ModLoaderType.Unknown &&
      selectedType !== externalType
    ) {
      setSelectedType(externalType);

      if (selectedModLoader.version) {
        setSelectedId(selectedModLoader.version);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedModLoader.loaderType]);

  function isModLoaderResourceInfo(
    version: ModLoaderResourceInfo | OptiFineResourceInfo
  ): version is ModLoaderResourceInfo {
    return (version as ModLoaderResourceInfo).loaderType !== undefined;
  }

  const buildOptionItems = useCallback(
    (
      version: ModLoaderResourceInfo | OptiFineResourceInfo
    ): OptionItemProps => {
      const isModLoader = isModLoaderResourceInfo(version);
      let title = isModLoader ? version.version : version?.filename;
      return {
        title,
        description: isModLoader && version.description,
        prefixElement: (
          <HStack spacing={2.5}>
            <Radio value={title} colorScheme={primaryColor} />
            <Image
              src={`/images/icons/${isModLoader ? modLoaderTypesToIcon[version.loaderType] : "OptiFine.png"}`}
              alt={title}
              boxSize="28px"
              borderRadius="4px"
            />
          </HStack>
        ),
        titleExtra: (() => {
          const stableFlag = isModLoader
            ? version.stable
            : !version.patch.startsWith("pre");
          if (stableFlag == null) return;
          return (
            <Tag colorScheme={primaryColor} className="tag-xs">
              {t(`LoaderSelector.${stableFlag ? "stable" : "beta"}`)}
            </Tag>
          );
        })(),
        children: <></>,
        isFullClickZone: true,
        onClick: () => {
          if (isModLoader) {
            onSelectModLoader(version);
          } else {
            onSelectOptiFine?.(version);
          }
          setSelectedId(title);
        },
      };
    },
    [primaryColor, t, onSelectModLoader, onSelectOptiFine]
  );

  const buildVersionList = useCallback(
    (data: LoaderVersionData, type: ModLoaderType | "OptiFine") => {
      if (type === "OptiFine") {
        return (data as OptiFineResourceInfo[]).map(buildOptionItems);
      }
      return (data as ModLoaderResourceInfo[])
        .map((loader) => ({
          ...loader,
          description:
            loader.description &&
            t("LoaderSelector.releaseDate", {
              date: ISOToDatetime(loader.description),
            }),
        }))
        .map(buildOptionItems);
    },
    [buildOptionItems, t]
  );

  // A slow response for a previously selected loader must not overwrite the
  // current selection, and a stalled IPC call must not leave the spinner up.
  const loadVersionList = useCallback(
    (type: ModLoaderType | "OptiFine", force = false) => {
      const requestId = ++requestIdRef.current;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }

      const cacheKey = `${selectedGameVersion.id}:${type}`;
      const cached = force ? undefined : cacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        setVersionList(buildVersionList(cached.data, type));
        setIsLoading(false);
        setLoadError(null);
        return;
      }

      setIsLoading(true);
      setLoadError(null);
      setVersionList([]);
      const errorTitle = t(
        "Services.resource.fetchModLoaderVersionList.error.title"
      );
      timeoutRef.current = setTimeout(() => {
        if (requestIdRef.current !== requestId) return;
        timeoutRef.current = null;
        setIsLoading(false);
        setLoadError(errorTitle);
      }, LOAD_TIMEOUT_MS);

      const request: Promise<InvokeResponse<LoaderVersionData>> =
        type === "OptiFine"
          ? ResourceService.fetchOptiFineVersionList(selectedGameVersion.id)
          : ResourceService.fetchModLoaderVersionList(
              selectedGameVersion.id,
              type
            );

      request
        .then((res) => {
          if (requestIdRef.current !== requestId) return;
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          setIsLoading(false);
          if (res.status === "success") {
            const data = res.data ?? [];
            cacheRef.current.set(cacheKey, { data, ts: Date.now() });
            setVersionList(buildVersionList(data, type));
            setLoadError(null);
          } else {
            setVersionList([]);
            setLoadError(res.details || res.message || errorTitle);
            toast({
              status: "error",
              title: res.message,
              description: res.details,
            });
          }
        })
        .catch(() => {
          if (requestIdRef.current !== requestId) return;
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          setIsLoading(false);
          setLoadError(errorTitle);
        });
    },
    [selectedGameVersion.id, buildVersionList, t, toast]
  );

  // `loadVersionList` changes whenever a parent passes new callbacks, but the
  // fetch should only restart when the selected loader or game version does.
  const loadVersionListRef = useRef(loadVersionList);
  loadVersionListRef.current = loadVersionList;

  let selectableCardItems = modLoaderTypes
    .filter(
      (it) =>
        it != ModLoaderType.Cleanroom || selectedGameVersion.id === "1.12.2"
    )
    .map(
      (type): SelectableCardProps => ({
        title: type,
        iconSrc: `/images/icons/${modLoaderTypesToIcon[type]}`,
        description:
          selectedModLoader.loaderType !== ModLoaderType.Unknown
            ? selectedModLoader.loaderType === type
              ? selectedModLoader.version ||
                t("LoaderSelector.noVersionSelected")
              : t("LoaderSelector.notCompatibleWith", {
                  item: selectedModLoader.loaderType,
                })
            : t("LoaderSelector.noVersionSelected"),
        displayMode: "selector",
        isLoading,
        isSelected: type === selectedModLoader.loaderType,
        isChevronShown: selectedType !== type,
        onSelect: () => {
          setSelectedType(type);
          if (selectedModLoader.loaderType !== type) {
            onSelectModLoader({
              loaderType: type,
              version: "",
              description: "",
            });
            setSelectedId("");
          } else {
            setSelectedId(selectedModLoader.version);
          }
          if (
            type !== ModLoaderType.Forge ||
            (selectedOptiFine && !selectedOptiFine.filename)
          ) {
            // When OptiFine is not compatible with the selected mod loader, or selected without a version, clear it
            onSelectOptiFine?.(undefined);
          }
        },
        onCancel: () => {
          if (selectedType === type) {
            if (!!selectedOptiFine) {
              setSelectedType("OptiFine");
              setSelectedId(selectedOptiFine!.filename);
            } else {
              setSelectedType(ModLoaderType.Unknown);
              setSelectedId("");
            }
          }
          onSelectModLoader(defaultModLoaderResourceInfo);
        },
      })
    );

  if (typeof onSelectOptiFine === "function") {
    selectableCardItems.push({
      title: "OptiFine",
      iconSrc: "/images/icons/OptiFine.png",
      description: selectedOptiFine
        ? selectedOptiFine.type + " " + selectedOptiFine.patch
        : selectedModLoader.loaderType === ModLoaderType.Forge ||
            selectedModLoader.loaderType === ModLoaderType.Unknown
          ? t("LoaderSelector.noVersionSelected")
          : t("LoaderSelector.notCompatibleWith", {
              item: selectedModLoader.loaderType,
            }),
      displayMode: "selector",
      isLoading,
      isSelected: !!selectedOptiFine,
      isDisabled: !(
        selectedModLoader.loaderType === ModLoaderType.Forge ||
        selectedModLoader.loaderType === ModLoaderType.Unknown
      ),
      isChevronShown: selectedType !== "OptiFine",
      onSelect: () => {
        setSelectedType("OptiFine");
        if (!selectedOptiFine) {
          onSelectOptiFine?.({ filename: "", patch: "", type: "" });
          setSelectedId("");
        } else {
          setSelectedId(selectedOptiFine.filename);
        }
        if (
          selectedModLoader.loaderType !== ModLoaderType.Unknown &&
          !selectedModLoader.version
        ) {
          onSelectModLoader(defaultModLoaderResourceInfo);
        }
      },
      onCancel: () => {
        const hasValidModLoader =
          selectedModLoader.loaderType !== ModLoaderType.Unknown &&
          !!selectedModLoader.version;

        if (selectedType === "OptiFine") {
          if (hasValidModLoader) {
            setSelectedType(selectedModLoader.loaderType);
            setSelectedId(selectedModLoader.version);
          } else {
            setSelectedType(ModLoaderType.Unknown);
            setSelectedId("");
            onSelectModLoader(defaultModLoaderResourceInfo);
          }
        }
        onSelectOptiFine?.(undefined);
      },
    });
  }

  useEffect(() => {
    if (selectedType === "OptiFine") {
      loadVersionListRef.current("OptiFine");
    } else if (selectedType !== ModLoaderType.Unknown) {
      loadVersionListRef.current(selectedType);
    } else {
      ++requestIdRef.current;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      setVersionList([]);
      setLoadError(null);
      setIsLoading(false);
    }
  }, [selectedType, selectedGameVersion.id]);

  useEffect(
    () => () => {
      ++requestIdRef.current;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    []
  );

  // Scroll selected item into view when version list changes or selected item changes
  useEffect(() => {
    const list = selectableCardListRef.current;
    if (!list) return;
    const selectedCard = list.querySelector<HTMLElement>(
      '[data-loader-selected="true"]'
    );
    if (!selectedCard) return;

    const frame = requestAnimationFrame(() => {
      selectedCard.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [selectedModLoader.loaderType, selectedOptiFine?.filename, selectedType]);

  return (
    <HStack {...props} w="100%" h="100%" spacing={4} overflow="hidden">
      {mode !== "optifine" && (
        <VStack
          spacing={3.5}
          h="100%"
          overflowY="auto"
          overflowX="hidden"
          flexShrink={0}
          ref={selectableCardListRef}
        >
          {selectableCardItems.map((item, index) => (
            <SelectableCard
              key={index}
              {...item}
              minW="3xs"
              w="100%"
              data-loader-selected={item.isSelected ? "true" : undefined}
            />
          ))}
        </VStack>
      )}
      <Section overflow="auto" flexGrow={1} w="100%" h="100%">
        {isLoading ? (
          <Center h="100%">
            <LoadingSpinner size={16} color="gray" />
          </Center>
        ) : loadError ? (
          <Center h="100%">
            <VStack spacing={3}>
              <Text fontSize="sm" className="secondary-text" textAlign="center">
                {loadError}
              </Text>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<LuRotateCcw />}
                onClick={() =>
                  loadVersionListRef.current(
                    selectedType === "OptiFine" ? "OptiFine" : selectedType,
                    true
                  )
                }
              >
                {t("General.refresh")}
              </Button>
            </VStack>
          </Center>
        ) : versionList.length === 0 ? (
          <Center h="100%">
            <Empty withIcon={false} size="sm" />
          </Center>
        ) : (
          <RadioGroup value={selectedId} onChange={setSelectedId} h="100%">
            <VirtualOptionItemGroup h="100%" items={versionList} />
          </RadioGroup>
        )}
      </Section>
    </HStack>
  );
};
