import {
  Avatar,
  Box,
  HStack,
  Icon,
  IconButton,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuBoxes } from "react-icons/lu";
import Empty from "@/components/common/empty";
import { useGlobalData } from "@/contexts/global-data";
import { LocalModInfo } from "@/models/instance/misc";
import { InstanceService } from "@/services/instance";
import styles from "@/styles/mod-crate.module.css";
import { MOD_DRAG_MIME } from "@/utils/mod-dnd";

/** A mod that has been downloaded/installed, tagged with the instance it lives in. */
interface CrateMod {
  info: LocalModInfo;
  instanceName: string;
}

const ModCrate: React.FC = () => {
  const { t } = useTranslation();
  const { getInstanceList } = useGlobalData();

  const [open, setOpen] = useState(false);
  const [mods, setMods] = useState<CrateMod[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const list = getInstanceList() || [];
      if (list.length === 0) {
        setMods([]);
        return;
      }
      setLoading(true);
      try {
        const results = await Promise.all(
          list.map(async (inst) => {
            try {
              const res = await InstanceService.retrieveLocalModList(inst.id);
              if (res.status === "success") {
                return res.data.map((m) => ({
                  info: m,
                  instanceName: inst.name,
                }));
              }
            } catch {
              /* not a Tauri runtime or instance has no mods */
            }
            return [] as CrateMod[];
          })
        );
        if (!cancelled) setMods(results.flat());
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [getInstanceList]);

  const count = mods.length;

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
              <VStack align="stretch" spacing={1}>
                {mods.map(({ info, instanceName }, idx) => (
                  <HStack
                    key={`${instanceName}-${info.fileName}-${idx}`}
                    className={styles.modRow}
                    spacing={2.5}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(MOD_DRAG_MIME, info.filePath);
                      // Fallback so the drop target can read the path even if
                      // the custom MIME type is stripped by the browser.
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
                    <Text
                      className={styles.instanceTag}
                      noOfLines={1}
                      flexShrink={0}
                    >
                      {instanceName}
                    </Text>
                  </HStack>
                ))}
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
