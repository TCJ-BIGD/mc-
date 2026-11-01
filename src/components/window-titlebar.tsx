import { Flex, HStack, Image, Text } from "@chakra-ui/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuMaximize2, LuMinimize2, LuMinus, LuX } from "react-icons/lu";
import { CommonIconButton } from "@/components/common/common-icon-button";
import { useLauncherConfig } from "@/contexts/config";
import { useExtensionHost } from "@/contexts/extension/host";
import { isTauri } from "@/utils/env";

// The bar is invisible (the sheets bleed to the window edge), so it only
// carries the drag strip and the native window buttons. The ink follows the
// surface underneath: dark over a white page, light over the launch artwork
// and over the dark backdrop of the secondary windows.
const TITLEBAR_FG_DARK = "rgba(30, 41, 59, 0.88)";
const TITLEBAR_FG_LIGHT = "rgba(226, 236, 252, 0.92)";

const MainWindowExtensionTitle = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { extensionList } = useExtensionHost();

  const textColor = TITLEBAR_FG_DARK;

  const extensionIdentifier = (() => {
    if (!router.isReady) return undefined;
    const path = router.asPath.split("?")[0];
    if (path.startsWith("/extension/")) {
      return decodeURIComponent(path.slice("/extension/".length).split("/")[0]);
    }
    if (path.startsWith("/extensions/")) {
      return decodeURIComponent(
        path.slice("/extensions/".length).split("/")[0]
      );
    }
    return undefined;
  })();

  const extensionName = extensionList?.find(
    (extension) => extension.identifier === extensionIdentifier
  )?.name;

  if (!extensionName) return null;

  return (
    <Flex
      position="absolute"
      inset={0}
      align="center"
      justify="center"
      pointerEvents="none"
    >
      <Text fontSize="xs-sm" color={textColor}>
        {t("WindowTitlebar.extensionProvidedPage", {
          name: extensionName,
        })}
      </Text>
    </Flex>
  );
};

const WindowTitlebar = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const osType = config.basicInfo.osType;

  const isLinux = osType === "linux";
  const isMac = osType === "macos" || osType === "darwin";
  const isWindows = osType === "windows";

  const titlebarHeight = isWindows ? 32 : 28; // the same as Windows 11 / macOS 15 native titlebar height.

  const [isMacFullscreen, setIsMacFullscreen] = useState(false);
  const [isLinuxMaximized, setIsLinuxMaximized] = useState(false);
  const [isMainWindow, setIsMainWindow] = useState(true);
  const [windowTitle, setWindowTitle] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isTauri()) return; // plain-browser preview: no native window to drive

    const currentWindow = getCurrentWindow();
    const isMain = currentWindow.label === "main";
    setIsMainWindow(isMain);

    if (isMain) return;

    const titleKey: string | undefined = {
      "/standalone/game-error": "Tauri.windowTitle.gameError",
      "/standalone/game-log": "Tauri.windowTitle.gameLog",
    }[router.pathname];

    (async () => {
      if (titleKey) {
        const title = t(titleKey);
        setWindowTitle(title);
      } else {
        setWindowTitle(await currentWindow.title());
      }
    })();
  }, [router.pathname, t]);

  const linuxWindowButtons = [
    {
      icon: LuMinus,
      label: "Minimize",
      onClick: async () => {
        if (!isTauri()) return;
        await getCurrentWindow().minimize();
      },
    },
    {
      icon: isLinuxMaximized ? LuMinimize2 : LuMaximize2,
      label: "Maximize",
      onClick: async () => {
        if (!isTauri()) return;
        await getCurrentWindow().toggleMaximize();
      },
    },
    {
      icon: LuX,
      label: "Close",
      onClick: async () => {
        if (!isTauri()) return;
        await getCurrentWindow().close();
      },
      colorScheme: "red",
    },
  ];

  // Prevent top-area clicks from closing modal overlay.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const blockOverlayCloseAtTop = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.clientY <= titlebarHeight &&
        document.querySelector(".chakra-modal__overlay") &&
        !target?.closest(
          "[data-titlebar-control], .decorum-tb-btn, [data-tauri-decorum-tb]"
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", blockOverlayCloseAtTop, true);
    return () => {
      document.removeEventListener("click", blockOverlayCloseAtTop, true);
    };
  }, [titlebarHeight]);

  // Listen linux window maximize/unmaximize, change maximize icon accordingly.
  useEffect(() => {
    if (typeof window === "undefined" || !isLinux) return;
    const currentWindow = getCurrentWindow();
    let unlistenResized: (() => void) | undefined;
    const syncMaximized = async () => {
      setIsLinuxMaximized(await currentWindow.isMaximized());
    };

    (async () => {
      await syncMaximized();
      unlistenResized = await currentWindow.onResized(syncMaximized);
    })();

    return () => {
      if (unlistenResized) {
        unlistenResized();
      }
    };
  }, [isLinux]);

  // Remove decorum fallback titlebar if it was created before React host mounted.
  useEffect(() => {
    if (typeof window === "undefined" || !isWindows) return;
    const host = document.getElementById("sjmcl-window-decorum-host");
    if (!host) return;

    const allHosts = Array.from(
      document.querySelectorAll<HTMLElement>("[data-tauri-decorum-tb]")
    );

    allHosts.forEach((el) => {
      if (el === host) return;
      const buttons = Array.from(
        el.querySelectorAll<HTMLElement>(".decorum-tb-btn")
      );
      if (
        buttons.length > 0 &&
        host.querySelector(".decorum-tb-btn") === null
      ) {
        buttons.forEach((btn) => host.appendChild(btn));
      }
      el.remove();
    });
  }, [isWindows]);

  // Listen macOS native fullscreen mode, make titlebar hidden.
  useEffect(() => {
    if (typeof window === "undefined" || !isMac) return;
    const currentWindow = getCurrentWindow();
    let unlistenResized: (() => void) | undefined;
    const syncFullscreen = async () => {
      setIsMacFullscreen(await currentWindow.isFullscreen());
    };
    (async () => {
      await syncFullscreen();
      unlistenResized = await currentWindow.onResized(syncFullscreen);
    })();

    return () => {
      if (unlistenResized) {
        unlistenResized();
      }
    };
  }, [isMac]);

  if (isMac && isMacFullscreen) return null;

  // the launch hero paints its own dark artwork right up to the window edge
  const isArtworkRoute =
    router.pathname === "/launch" || router.pathname === "/";

  return (
    // The main window has no visible title bar — the page sheet bleeds all the
    // way to the top edge, so this is just a transparent overlay holding the
    // native window buttons (dragging happens on the side rail instead).
    // Secondary windows (game log / error) keep a slim real bar with their title.
    <Flex
      position="fixed"
      top={0}
      left={0}
      right={0}
      h={`${titlebarHeight}px`}
      color={
        isMainWindow && !isArtworkRoute ? TITLEBAR_FG_DARK : TITLEBAR_FG_LIGHT
      }
      zIndex={9999}
      pointerEvents="none"
      justify={isMainWindow ? "flex-end" : "space-between"}
      {...(!isMainWindow && {
        bg: "rgba(7, 13, 26, 0.72)",
        backdropFilter: "blur(14px) saturate(140%)",
        borderBottom: "1px solid rgba(96, 165, 250, 0.16)",
      })}
    >
      {isMainWindow && !router.pathname.startsWith("/standalone") && (
        <MainWindowExtensionTitle />
      )}
      {!isMainWindow && (
        <HStack
          data-tauri-drag-region
          flex="1"
          minW={0}
          h="100%"
          align="center"
          spacing={2}
          pl={2}
          pointerEvents="auto"
        >
          <Image src="/images/icons/Logo_sdcl.svg" alt="SDCL" boxSize="16px" />
          {windowTitle && (
            <Text fontSize="xs-sm" fontWeight="semibold" noOfLines={1}>
              {windowTitle}
            </Text>
          )}
        </HStack>
      )}
      {isWindows && (
        <HStack
          id="sjmcl-window-decorum-host"
          data-tauri-decorum-tb
          spacing={0}
          h="100%"
          flexShrink={0}
          pointerEvents="auto"
        />
      )}
      {isLinux && (
        <HStack
          spacing={0}
          h="100%"
          align="center"
          pr={2}
          flexShrink={0}
          pointerEvents="auto"
        >
          {linuxWindowButtons.map((button) => (
            <CommonIconButton
              key={button.label}
              data-titlebar-control
              icon={button.icon}
              label={button.label}
              withTooltip={false}
              borderRadius="full"
              h={18}
              colorScheme={button.colorScheme}
              onClick={button.onClick}
            />
          ))}
        </HStack>
      )}
    </Flex>
  );
};

export default WindowTitlebar;
