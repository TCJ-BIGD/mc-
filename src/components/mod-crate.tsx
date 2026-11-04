import {
  Avatar,
  Box,
  HStack,
  Icon,
  IconButton,
  Text,
  VStack,
  useToast,
} from "@chakra-ui/react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuBoxes, LuFolderOpen, LuTrash2 } from "react-icons/lu";
import Empty from "@/components/common/empty";
import { useGlobalData } from "@/contexts/global-data";
import { useSharedModals } from "@/contexts/shared-modal";
import { LocalModInfo } from "@/models/instance/misc";
import { InstanceService } from "@/services/instance";
import { UtilsService } from "@/services/utils";
import styles from "@/styles/mod-crate.module.css";
import { MOD_DRAG_MIME } from "@/utils/mod-dnd";
import { getModLibraryFolders, scanFolderForMods } from "@/utils/mod-library";

/** A mod that has been downloaded/installed, tagged with where it lives. */
interface CrateMod {
  info: LocalModInfo;
  /** Instance name for installed mods, or the download-folder label. */
  instanceName: string;
  /** `instance` = installed in some instance; `library` = downloaded folder. */
  kind: "instance" | "library";
}

const ModRow: React.FC<{
  mod: CrateMod;
  onDelete: (mod: CrateMod) => void;
}> = ({ mod, onDelete }) => {
  const { t } = useTranslation();
  const { info, instanceName } = mod;
  return (
    <HStack
      className={styles.modRow}
      spacing={2.5}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MOD_DRAG_MIME, info.filePath);
        // Fallback so the drop target can read the path even if the custom
        // MIME type is stripped by the browser.
        e.dataTransfer.setData("text/plain", info.filePath);
        e.dataTransfer.effectAllowed = "copy";
      }}
    >
      <Avatar
        src={info.iconSrc}
        name={info.name}
        boxSize="28px"
        borderRadius="5px"
        flexShrink={0}
      />
      <VStack align="flex-start" spacing={0} minW={0} flex="1">
        <Text className={styles.modName} noOfLines={1}>
          {info.translatedName || info.name}
        </Text>
        <Text className={styles.modMeta} noOfLines={1}>
          {info.version}
        </Text>
      </VStack>
      <Text className={styles.instanceTag} noOfLines={1} flexShrink={0}>
        {instanceName}
      </Text>
      <IconButton
        aria-label={t("ModCrate.delete")}
        icon={<LuTrash2 />}
        size="xs"
        variant="ghost"
        className={styles.deleteBtn}
        flexShrink={0}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => onDelete(mod)}
      />
    </HStack>
  );
};

const ModGroup: React.FC<{
  label: string;
  mods: CrateMod[];
  folder?: boolean;
  onDelete: (mod: CrateMod) => void;
}> = ({ label, mods, folder, onDelete }) => (
  <Box>
    <HStack className={styles.groupHead} spacing={1.5}>
      {folder && <Icon as={LuFolderOpen} boxSize={3} />}
      <Text className={styles.groupHeadText}>{label}</Text>
      <Text className={styles.groupHeadCount}>{mods.length}</Text>
    </HStack>
    <VStack align="stretch" spacing={1} mt={1}>
      {mods.map((mod, idx) => (
        <ModRow
          key={`${mod.kind}-${mod.instanceName}-${mod.info.fileName}-${idx}`}
          mod={mod}
          onDelete={onDelete}
        />
      ))}
    </VStack>
  </Box>
);

const ModCrate: React.FC = () => {
  const { t } = useTranslation();
  const { getInstanceList } = useGlobalData();
  const { openGenericConfirmDialog } = useSharedModals();
  const toast = useToast();

  const [open, setOpen] = useState(false);
  const [mods, setMods] = useState<CrateMod[]>([]);
  const [loading, setLoading] = useState(false);

  const handleDelete = useCallback(
    (mod: CrateMod) => {
      const modName = mod.info.translatedName || mod.info.name;
      openGenericConfirmDialog({
        title: t("ModCrate.deleteConfirm"),
        body: t("ModCrate.deleteConfirmDesc", { modName }),
        btnOK: t("General.delete"),
        isAlert: true,
        onOKCallback: () => {
          UtilsService.deleteFile(mod.info.filePath)
            .then((res) => {
              if (res.status === "success") {
                setMods((prev) =>
                  prev.filter((m) => m.info.filePath !== mod.info.filePath)
                );
                toast({
                  title: t("ModCrate.deleteSuccess", { modName }),
                  status: "success",
                });
              } else {
                toast({
                  title: res.message,
                  description: res.details,
                  status: "error",
                });
              }
            })
            .catch((e) => {
              toast({
                title: String(e),
                status: "error",
              });
            });
        },
      });
    },
    [openGenericConfirmDialog, t, toast]
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const list = getInstanceList() || [];
      setLoading(true);
      try {
        // 1) mods already installed in instances
        const instanceMods: CrateMod[] = [];
        if (list.length > 0) {
          const results = await Promise.all(
            list.map(async (inst) => {
              try {
                const res = await InstanceService.retrieveLocalModList(inst.id);
                if (res.status === "success") {
                  return res.data.map((m) => ({
                    info: m,
                    instanceName: inst.name,
                    kind: "instance" as const,
                  }));
                }
              } catch {
                /* not a Tauri runtime or instance has no mods */
              }
              return [] as CrateMod[];
            })
          );
          instanceMods.push(...results.flat());
        }

        // 2) mods sitting in the user's download folders (not yet installed)
        const installedNames = new Set(
          instanceMods.map((m) => m.info.fileName)
        );
        const folders = await getModLibraryFolders();
        const libResults = await Promise.all(
          folders.map((f) => scanFolderForMods(f))
        );
        const libraryMods: CrateMod[] = libResults
          .flat()
          .filter((m) => !installedNames.has(m.fileName))
          .map((info) => ({
            info,
            instanceName: t("ModCrate.downloadFolder"),
            kind: "library" as const,
          }));

        if (!cancelled) setMods([...instanceMods, ...libraryMods]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [getInstanceList, open, t]);

  const count = mods.length;
  const instanceMods = mods.filter((m) => m.kind === "instance");
  const libraryMods = mods.filter((m) => m.kind === "library");

  return (
    <Box className={styles.crate}>
      {open && (
        <Box
          className={styles.panel}
          role="dialog"
          aria-label={t("ModCrate.title")}
        >
          <HStack className={styles.panelHead} justify="space-between">
            <HStack spacing={1.5}>
              <Icon as={LuBoxes} boxSize={3.5} />
              <Text fontSize="sm" fontWeight="semibold">
                {t("ModCrate.title")}
              </Text>
            </HStack>
            <Text fontSize="2xs" className={styles.count}>
              {count}
            </Text>
          </HStack>

          <Box className={styles.panelBody}>
            {loading ? (
              <Text fontSize="xs" className={styles.hint}>
                {t("ModCrate.loading")}
              </Text>
            ) : mods.length === 0 ? (
              <Empty
                withIcon={false}
                size="sm"
                description={t("ModCrate.empty")}
              />
            ) : (
              <VStack align="stretch" spacing={2}>
                {instanceMods.length > 0 && (
                  <ModGroup
                    label={t("ModCrate.installed")}
                    mods={instanceMods}
                    onDelete={handleDelete}
                  />
                )}
                {libraryMods.length > 0 && (
                  <ModGroup
                    label={t("ModCrate.downloadFolder")}
                    mods={libraryMods}
                    folder
                    onDelete={handleDelete}
                  />
                )}
              </VStack>
            )}
          </Box>
        </Box>
      )}

      <IconButton
        aria-label={t("ModCrate.title")}
        icon={
          <Box position="relative" display="inline-flex">
            <Icon as={LuBoxes} boxSize={5} />
            {count > 0 && (
              <Box className={styles.badge}>{count > 99 ? "99+" : count}</Box>
            )}
          </Box>
        }
        className={styles.crateBtn}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
    </Box>
  );
};

export default ModCrate;
