import {
  Box,
  Button,
  Flex,
  HStack,
  Text,
  useColorModeValue,
  useDisclosure,
} from "@chakra-ui/react";
import { exit } from "@tauri-apps/api/app";
import { appLogDir, join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import { t } from "i18next";
import { useRouter } from "next/router";
import { CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import {
  LuGrid2X2Plus,
  LuLanguages,
  LuPackagePlus,
  LuScrollText,
} from "react-icons/lu";
import AdvancedCard from "@/components/common/advanced-card";
import DevToolbar from "@/components/dev/dev-toolbar";
import LanguageMenu from "@/components/language-menu";
import ModCrate from "@/components/mod-crate";
import WelcomeAndTermsModal from "@/components/modals/welcome-and-terms-modal";
import SideNav from "@/components/side-nav";
import BootLogo from "@/components/special/boot-logo";
import {
  FileDnDProvider,
  useFileDnD,
} from "@/components/special/file-dnd-overlay";
import GrassMascot from "@/components/special/grass-mascot";
import WindowTitlebar from "@/components/window-titlebar";
import { useLauncherConfig } from "@/contexts/config";
import { useExtensionHost } from "@/contexts/extension/host";
import { useSharedModals } from "@/contexts/shared-modal";
import cardStyles from "@/styles/card.module.css";
import { isDev, isTauri } from "@/utils/env";

interface MainLayoutProps {
  children: React.ReactNode;
}

// Settings pages and content pages share one white sheet; the only difference
// is that settings rows drop their own card frames (see card.module.css).
const isSettingsRoute = (pathname: string) => pathname.startsWith("/settings");

// The cold-boot logo is an introduction, not a loading screen: it is shown
// once on the very first launch and never again. The flag is written only after
// `onComplete` fires, so closing the window mid-animation still lets the user
// watch the full sequence next time.
const BOOT_ANIMATION_PLAYED_KEY = "sdcl.bootAnimationPlayed";

// Dev-only escape hatch (?splash=1) to inspect the intro in a browser. It must
// not consume the first-launch flag, otherwise a release build sharing the
// same WebView profile would skip its own introduction.
const isSplashPreview = () =>
  isDev &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("splash");

const MainLayout = ({ children }: MainLayoutProps) => {
  const router = useRouter();
  const isStandAlone = router.pathname.startsWith("/standalone");
  const { config, update, bgImageSrc } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;
  const { openGenericConfirmDialog } = useSharedModals();

  // The launcher window is frameless (`decorations: false`): the native
  // minimise / maximise / close buttons float in the top-right corner. Keep a
  // slim strip free for them so page content never ends up underneath — in the
  // plain browser preview there are no buttons, so the pages bleed to the edge.
  // The launch hero is pure artwork with nothing interactive in that corner, so
  // it stays full-bleed and the buttons float over the decoration.
  const topInset =
    isTauri() && router.pathname !== "/launch"
      ? config.basicInfo.osType === "windows"
        ? 32
        : 28
      : 0;

  const isStartupFlowStarted = useRef(false);

  // `isTauri()` can only answer on the client: on the server there is no
  // `window`, so it replies "false" while the desktop shell replies "true".
  // Branching the tree on it directly made the first client render disagree
  // with the server HTML (BootLogo vs. the whole layout), which made React
  // throw the server tree away ("Expected server HTML to contain a matching
  // <span> in <div>"). Both sides now start from the same neutral "ssr" state
  // and the real environment is resolved in an effect, after hydration.
  const [clientEnv, setClientEnv] = useState<"ssr" | "tauri" | "browser">(
    "ssr"
  );

  // "pending" is the shared server/hydration state (a plain light screen, no
  // animation). After hydration it becomes "play" (first launch) or "done"
  // (already seen). "play" is left ONLY through BootLogo's onComplete, so the
  // 4.2s choreography always finishes — backend config arriving early no
  // longer cuts the intro short, and a config that never arrives no longer
  // traps the UI behind the splash.
  const [bootPhase, setBootPhase] = useState<"pending" | "play" | "done">(
    "pending"
  );

  useEffect(() => {
    setClientEnv(isTauri() ? "tauri" : "browser");
    if (isSplashPreview()) {
      setBootPhase("play");
      return;
    }
    let played = false;
    try {
      played = window.localStorage.getItem(BOOT_ANIMATION_PLAYED_KEY) === "1";
    } catch {
      // storage unavailable → show the introduction once more
    }
    setBootPhase(played ? "done" : "play");
  }, []);

  const handleBootComplete = useCallback(() => {
    if (!isSplashPreview()) {
      try {
        window.localStorage.setItem(BOOT_ANIMATION_PLAYED_KEY, "1");
      } catch {
        // ignore: the intro may replay if storage stays unavailable
      }
    }
    setBootPhase("done");
  }, []);

  const {
    isOpen: isWelcomeAndTermsModalOpen,
    onOpen: onWelcomeAndTermsModalOpen,
    onClose: onWelcomeAndTermsModalClose,
  } = useDisclosure();

  const openUnavailableExePathDialog = useCallback(
    (onContinue: () => void) => {
      openGenericConfirmDialog({
        title: t("UnavailableExePathAlertDialog.dialog.title"),
        body: t("UnavailableExePathAlertDialog.dialog.content"),
        btnCancel: t("UnavailableExePathAlertDialog.dialog.btnContinue"),
        onCancelCallback: onContinue,
        btnOK: t("General.exit"),
        onOKCallback: () => exit(0),
        footerLeft: (
          <HStack spacing={2}>
            <LuLanguages />
            <LanguageMenu placement="top" />
          </HStack>
        ),
        isAlert: true,
        closeOnEsc: false,
        closeOnOverlayClick: false,
        showCloseBtn: false,
      });
    },
    [openGenericConfirmDialog]
  );

  const openLastExitedAbnormallyDialog = useCallback(
    (onContinue: () => void) => {
      openGenericConfirmDialog({
        title: t("LastExitedAbnormallyDialog.dialog.title"),
        btnCancel: "",
        showSuppressBtn: true,
        suppressKey: "lastExitedAbnormally",
        onOKCallback: onContinue,
        onCancelCallback: onContinue,
        body: (
          <Text color="gray.500">
            {t("LastExitedAbnormallyDialog.dialog.content")}
          </Text>
        ),
        footerLeft: (
          <HStack>
            <LuScrollText />
            <Button
              variant="link"
              colorScheme={primaryColor}
              onClick={async () => {
                const _appLogDir = await appLogDir();
                const launcherLogDir = await join(_appLogDir, "launcher");
                await openPath(launcherLogDir);
              }}
            >
              {t("LastExitedAbnormallyDialog.dialog.viewLog")}
            </Button>
          </HStack>
        ),
      });
    },
    [openGenericConfirmDialog, primaryColor]
  );

  useEffect(() => {
    if (config.mocked || isStandAlone || isStartupFlowStarted.current) return;
    // On the first launch let the intro finish before the welcome/terms modal
    // (or the abnormal-exit prompt) pops on top of the animation. The effect
    // re-runs when bootPhase flips to "done" and then starts the flow once.
    if (bootPhase === "play") return;
    isStartupFlowStarted.current = true;

    // update `last_run_exited_normally` to false, will be updated when this run ends with normal exit.
    update("lastRunExitedNormally", false);

    const handleStartup = async () => {
      if (!config.basicInfo.isExePathAvailable) {
        await new Promise<void>((resolve) => {
          openUnavailableExePathDialog(resolve);
        });
      }

      if (!config.lastRunExitedNormally) {
        await new Promise<void>((resolve) => {
          openLastExitedAbnormallyDialog(resolve);
        });
      }

      // update run count, conditionally show some modals.
      if (!config.runCount) {
        setTimeout(() => {
          onWelcomeAndTermsModalOpen();
        }, 300); // some delay to avoid sudden popup
      } else {
        let newCount = config.runCount + 1;
        update("runCount", newCount);
      }
    };

    handleStartup();
  }, [
    config.mocked,
    bootPhase,
    config.runCount,
    config.lastRunExitedNormally,
    config.basicInfo.isExePathAvailable,
    isStandAlone,
    openLastExitedAbnormallyDialog,
    openUnavailableExePathDialog,
    onWelcomeAndTermsModalOpen,
    update,
  ]);

  // update font family to body CSS by config.
  useEffect(() => {
    const body = document.body;
    const fontFamily = config.appearance.font.fontFamily;

    if (fontFamily !== "%built-in") {
      body.setAttribute("use-custom-font", "true");
      body.style.setProperty("--custom-global-font-family", fontFamily);
    } else {
      body.removeAttribute("use-custom-font");
      body.style.removeProperty("--custom-global-font-family");
    }
  }, [config.appearance.font.fontFamily]);

  // update font size to body CSS by config.
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const prevMd =
      parseFloat(
        getComputedStyle(root).getPropertyValue("--chakra-fontSizes-md")
      ) || 1;
    const ratio =
      Math.min(115, Math.max(85, config.appearance.font.fontSize)) /
      100 /
      prevMd;

    const computedStyle = getComputedStyle(root);
    for (let i = 0; i < computedStyle.length; i++) {
      const key = computedStyle[i];
      if (key.startsWith("--chakra-fontSizes-")) {
        const originalValue =
          parseFloat(computedStyle.getPropertyValue(key)) || 1;
        body.style.setProperty(key, `${originalValue * ratio}rem`, "important");
      }
    }
  }, [config.appearance.font.fontSize]);

  const standaloneBgColor = useColorModeValue(
    "white",
    "var(--chakra-colors-gray-900)"
  );

  const linuxBorderStyle = {
    border: "0.5px solid",
    borderColor: "gray.500",
    borderRadius: "lg",
  };

  if (isStandAlone) {
    return (
      <Flex
        direction="column"
        h="100vh"
        overflow="hidden"
        {...(config.basicInfo.osType === "linux" && linuxBorderStyle)}
        style={{
          backgroundColor: standaloneBgColor,
        }}
      >
        <WindowTitlebar />
        <Box flex="1" minH={0} overflow="auto">
          {children}
        </Box>
        {isDev && <DevToolbar />}
      </Flex>
    );
  }

  // Server + hydration: both sides render the same plain light screen (the
  // inline <html> background in _document.tsx already paints it before any CSS
  // arrives). Repeat launches therefore never show the intro — not even for a
  // single frame — and there is no hydration mismatch.
  if (clientEnv === "ssr" || bootPhase === "pending") {
    return (
      <div
        aria-hidden="true"
        data-sdcl-boot-placeholder=""
        style={{
          position: "fixed",
          inset: 0,
          backgroundColor: "#eef2f7",
        }}
      />
    );
  }

  // First launch only (or ?splash=1 in dev): play the FULL 4.2s sequence.
  // onComplete is the sole exit, so an early backend config cannot cut the
  // intro short and a config that never arrives cannot trap the UI behind it.
  if (bootPhase === "play") return <BootLogo onComplete={handleBootComplete} />;

  return (
    <Flex
      direction="column"
      h="100vh"
      bgImg={`url('${bgImageSrc}')`}
      bgSize="cover"
      bgPosition="center"
      bgRepeat="no-repeat"
      {...(config.basicInfo.osType === "linux" && linuxBorderStyle)}
      overflow="hidden"
    >
      <WindowTitlebar />
      <Box position="relative" display="flex" flex="1" minH={0}>
        <Box
          className="sdcl-ambient"
          position="absolute"
          inset={0}
          zIndex={0}
          pointerEvents="none"
        />
        <Flex
          position="relative"
          zIndex={1}
          flex="1"
          minH={0}
          minW={0}
          overflow="hidden"
          align="stretch"
          gap={0}
        >
          <SideNav />
          <Box
            display="flex"
            flexDir="column"
            flex="1"
            minW={0}
            minH={0}
            position="relative"
            // Both branches are full-bleed: the launch hero paints its own
            // artwork, every other page is a white sheet that reaches the side
            // nav, the window edges and the bottom of the window.
            p={0}
          >
            {topInset > 0 && (
              <Box
                data-tauri-drag-region
                position="absolute"
                top={0}
                left={0}
                right={0}
                h={`${topInset}px`}
                zIndex={2}
              />
            )}
            <FileDnDProvider>
              <MainLayoutFileDnD />
              {router.pathname === "/launch" ? (
                <>{children}</>
              ) : (
                <AdvancedCard
                  level="back"
                  flex="1"
                  overflow="auto"
                  className={
                    isSettingsRoute(router.pathname)
                      ? cardStyles.settingsBoard
                      : cardStyles.pageBoard
                  }
                  // the sheet is edge-to-edge, so the only thing it has to
                  // dodge is the frameless window controls at the top
                  style={
                    {
                      // 4px baseline: the top inset is snapped to the scale
                      // instead of landing on an arbitrary pixel value
                      "--sdcl-sheet-top": `${Math.ceil((topInset + 10) / 4) * 4}px`,
                    } as CSSProperties
                  }
                >
                  {children}
                </AdvancedCard>
              )}

              <WelcomeAndTermsModal
                isOpen={isWelcomeAndTermsModalOpen}
                onClose={onWelcomeAndTermsModalClose}
              />

              {isDev && router.pathname.startsWith("/settings") && (
                <DevToolbar />
              )}
            </FileDnDProvider>

            {/* The mod crate floats over the account area (the accounts page and
                the instance manager) so users can drag an already-downloaded mod
                straight onto an instance's mod list. */}
            {router.pathname.startsWith("/accounts") && <ModCrate />}
          </Box>

          {/* The grass block + frog mascot is part of the shell, not of a page:
              it stands on the navigation rail and stays there no matter which
              page is showing. Mounted after the content sheet so its chat
              bubble is never painted underneath a page. */}
          <GrassMascot />
        </Flex>
      </Box>
    </Flex>
  );
};

// support modpack and extension import by DnD on the whole main-layout level
const MainLayoutFileDnD = () => {
  const { openSharedModal } = useSharedModals();
  const { handleAddExtension } = useExtensionHost();

  useFileDnD({
    extensions: ["zip", "mrpack"],
    titleKey: "MainLayout.fileDnD.title",
    descKey: "MainLayout.fileDnD.desc",
    icon: LuPackagePlus,
    onDrop: async ([path]) => {
      if (!path) return;
      openSharedModal("import-modpack", { path });
    },
  });

  useFileDnD({
    extensions: ["sjmclx"],
    titleKey: "ExtensionSettingsPage.fileDnD.title",
    descKey: "ExtensionSettingsPage.fileDnD.desc",
    icon: LuGrid2X2Plus,
    onDrop: async ([path]) => {
      if (!path) return;
      await handleAddExtension(path);
    },
  });

  return null;
};

export default MainLayout;
