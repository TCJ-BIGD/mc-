import { PlayerType } from "@/enums/account";
import { ModLoaderType } from "@/enums/instance";
import { defaultConfig } from "@/models/config";
import { ModLoaderStatus } from "@/models/instance/misc";

const darkThemeConfig = {
  ...defaultConfig,
  mocked: false,
  general: {
    ...defaultConfig.general,
    functionality: {
      ...defaultConfig.general.functionality,
      discoverPage: "on" as const,
    },
  },
  appearance: {
    ...defaultConfig.appearance,
    theme: {
      ...defaultConfig.appearance.theme,
      primaryColor: "teal",
      colorMode: "dark",
      headNavStyle: "standard" as const,
    },
  },
};

export function useLauncherConfig() {
  return {
    config: darkThemeConfig,
    setConfig: () => {},
    update: () => {},
    isZh: true,
    bgImageSrc: "/images/backgrounds/SDCL-dark.svg",
    isBgDarken: false,
    newerVersion: { version: "" },
    getJavaInfos: () => [],
  } as any;
}

const selectedPlayer = {
  id: "preview-player",
  name: "Steve",
  uuid: "00000000-0000-0000-0000-000000000000",
  avatar: [],
  playerType: PlayerType.Microsoft,
  textures: [],
};

const selectedInstance = {
  id: "preview-instance",
  iconSrc: "",
  name: "1.21.4 NeoForge 整合包",
  description: "preview",
  starred: true,
  playTime: 3600,
  versionPath: "",
  version: "1.21.4",
  majorVersion: "1.21",
  modLoader: {
    status: ModLoaderStatus.Installed,
    loaderType: ModLoaderType.NeoForge,
    version: "21.4.88",
  },
  supportQuickPlay: false,
  useSpecGameConfig: false,
  isVersionIsolated: true,
};

export function useGlobalData() {
  return {
    selectedPlayer,
    selectedInstance,
    getPlayerList: () => [selectedPlayer],
    getInstanceList: () => [selectedInstance],
    getAuthServerList: () => [],
    getGameVersionList: async () => [],
    isGameVersionListLoading: false,
  } as any;
}

export function useSharedModals() {
  return {
    openSharedModal: () => {},
    closeSharedModal: () => {},
    openGenericConfirmDialog: () => {},
  } as any;
}

export function useTaskContext() {
  return {
    tasks: [],
    generalPercent: 0,
    handleScheduleProgressiveTaskGroup: () => Promise.resolve(),
    handleStopProgressiveTaskGroup: () => Promise.resolve(),
    handleResumeProgressiveTaskGroup: () => Promise.resolve(),
    handleCancelProgressiveTaskGroup: () => Promise.resolve(),
    handleClearHistoryTaskGroups: () => {},
  } as any;
}

// mirrors the parser in src/contexts/task.tsx so DownloadTasksView can
// decompose mock task-group names in the preview
export const parseTaskGroup = (taskGroup: string) => {
  const lastAtIndex = taskGroup.lastIndexOf("@");
  let rawName = taskGroup;
  let timestamp = Date.now();
  if (lastAtIndex !== -1) {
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
    timestamp,
    isRetry: /^retry-/.test(name),
    rawName,
  };
};

export const useRouter = () =>
  ({
    pathname: "/launch",
    asPath: "/launch",
    route: "/launch",
    query: {},
    isReady: true,
    push: () => Promise.resolve(true),
    replace: () => Promise.resolve(true),
    back: () => {},
    prefetch: () => Promise.resolve(),
    events: { on() {}, off() {}, emit() {} },
  }) as any;
