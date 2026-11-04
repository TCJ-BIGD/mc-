import {
  Box,
  Button,
  Checkbox,
  HStack,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Radio,
  RadioGroup,
  Select,
  Spinner,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import { open } from "@tauri-apps/plugin-dialog";
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuBox, LuFolder, LuFolderOpen } from "react-icons/lu";
import { useToast } from "@/contexts/toast";
import { InstanceSubdirType } from "@/enums/instance";
import { OtherResourceType } from "@/enums/resource";
import { InstanceSummary } from "@/models/instance/misc";
import { InstanceService } from "@/services/instance";
import { addModLibraryFolder } from "@/utils/mod-library";

interface DownloadDestinationModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** 用户确认后回调，返回选中的「目录」绝对路径（不含文件名）。 */
  onConfirm: (destDir: string) => void;
  dirType: InstanceSubdirType;
  resourceType: OtherResourceType;
  fileName: string;
  instances: InstanceSummary[];
}

interface StoredDest {
  kind: "instance" | "custom";
  id?: string;
  path: string;
}

const storageKey = (resourceType: OtherResourceType) =>
  `sdcl.downloadDest.${resourceType}`;

const readStored = (resourceType: OtherResourceType): StoredDest | null => {
  try {
    const raw = localStorage.getItem(storageKey(resourceType));
    return raw ? (JSON.parse(raw) as StoredDest) : null;
  } catch {
    return null;
  }
};

const writeStored = (
  resourceType: OtherResourceType,
  dest: StoredDest | null
) => {
  try {
    if (dest)
      localStorage.setItem(storageKey(resourceType), JSON.stringify(dest));
    else localStorage.removeItem(storageKey(resourceType));
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略 */
  }
};

const DownloadDestinationModal: React.FC<DownloadDestinationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  dirType,
  resourceType,
  fileName,
  instances,
}) => {
  const { t } = useTranslation();
  const toast = useToast();

  const hasInstances = instances.length > 0;
  const [mode, setMode] = useState<"instance" | "custom">("instance");
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>("");
  const [instanceSubdir, setInstanceSubdir] = useState<string | null>(null);
  const [customDir, setCustomDir] = useState<string>("");
  const [remember, setRemember] = useState<boolean>(false);
  const [isResolving, setIsResolving] = useState<boolean>(false);

  // 打开时回填上次选择
  useEffect(() => {
    if (!isOpen) return;
    const stored = readStored(resourceType);
    if (stored) {
      if (
        stored.kind === "instance" &&
        instances.some((i) => i.id === stored.id)
      ) {
        setMode("instance");
        setSelectedInstanceId(stored.id || "");
      } else if (stored.kind === "custom") {
        setMode("custom");
        setCustomDir(stored.path);
      }
      setRemember(true);
    } else {
      setMode(hasInstances ? "instance" : "custom");
      setSelectedInstanceId(hasInstances ? (instances[0]?.id ?? "") : "");
      setCustomDir("");
      setRemember(false);
    }
    setInstanceSubdir(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, resourceType]);

  // 解析实例子目录用于预览（最终落盘目录以确认时为准）
  const resolveToken = useRef(0);
  useEffect(() => {
    if (mode !== "instance" || !selectedInstanceId) {
      setInstanceSubdir(null);
      return;
    }
    const token = ++resolveToken.current;
    setIsResolving(true);
    InstanceService.retrieveInstanceSubdirPath(selectedInstanceId, dirType)
      .then((r) => {
        if (token !== resolveToken.current) return;
        if (r.status === "success") {
          setInstanceSubdir(r.data);
        } else {
          setInstanceSubdir(null);
          toast({ title: r.message, description: r.details, status: "error" });
        }
      })
      .finally(() => {
        if (token === resolveToken.current) setIsResolving(false);
      });
  }, [mode, selectedInstanceId, dirType, toast]);

  const handleBrowse = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath: customDir || undefined,
    });
    if (selected && typeof selected === "string") {
      setCustomDir(selected);
    }
  };

  const canConfirm =
    mode === "instance"
      ? !!selectedInstanceId && !!instanceSubdir
      : !!customDir;

  const handleConfirm = () => {
    const dir = mode === "instance" ? instanceSubdir : customDir;
    if (!dir) return;
    if (remember) {
      writeStored(resourceType, {
        kind: mode,
        id: mode === "instance" ? selectedInstanceId : undefined,
        path: dir,
      });
    } else {
      writeStored(resourceType, null);
    }
    // 记录用户下载 mod 的自定义文件夹，让模组箱能持续追踪这些 mod
    if (mode === "custom" && resourceType === OtherResourceType.Mod) {
      addModLibraryFolder(dir);
    }
    onConfirm(dir);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>{t("DownloadsPage.destModal.title")}</ModalHeader>
        <ModalBody>
          <VStack spacing={4} align="stretch">
            <RadioGroup
              value={mode}
              onChange={(v) => setMode(v as "instance" | "custom")}
            >
              <Stack spacing={3}>
                <Box
                  p={3}
                  borderRadius="md"
                  borderWidth="1px"
                  borderColor={mode === "instance" ? "blue.400" : "gray.200"}
                  opacity={hasInstances ? 1 : 0.55}
                >
                  <Radio value="instance" isDisabled={!hasInstances}>
                    <HStack spacing={2}>
                      <LuBox />
                      <Text fontWeight="medium">
                        {t("DownloadsPage.destModal.instance")}
                      </Text>
                    </HStack>
                  </Radio>
                  {hasInstances && mode === "instance" && (
                    <Box mt={2} pl={6}>
                      <Select
                        value={selectedInstanceId}
                        onChange={(e) => setSelectedInstanceId(e.target.value)}
                        size="sm"
                      >
                        {instances.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.name}
                          </option>
                        ))}
                      </Select>
                      {isResolving ? (
                        <HStack mt={2} spacing={2}>
                          <Spinner size="xs" />
                          <Text fontSize="sm" color="gray.500">
                            …
                          </Text>
                        </HStack>
                      ) : instanceSubdir ? (
                        <Text
                          fontSize="sm"
                          color="gray.500"
                          mt={2}
                          wordBreak="break-all"
                        >
                          {t("DownloadsPage.destModal.previewDir")}{" "}
                          {instanceSubdir}
                        </Text>
                      ) : null}
                    </Box>
                  )}
                  {!hasInstances && (
                    <Text fontSize="sm" color="gray.500" mt={1} pl={6}>
                      {t("DownloadsPage.destModal.noInstance")}
                    </Text>
                  )}
                </Box>

                <Box
                  p={3}
                  borderRadius="md"
                  borderWidth="1px"
                  borderColor={mode === "custom" ? "blue.400" : "gray.200"}
                >
                  <Radio value="custom">
                    <HStack spacing={2}>
                      <LuFolder />
                      <Text fontWeight="medium">
                        {t("DownloadsPage.destModal.custom")}
                      </Text>
                    </HStack>
                  </Radio>
                  {mode === "custom" && (
                    <HStack mt={2} pl={6} spacing={2}>
                      <Input
                        value={customDir}
                        readOnly
                        size="sm"
                        placeholder={t("DownloadsPage.destModal.browseHint")}
                      />
                      <Button
                        leftIcon={<LuFolderOpen />}
                        onClick={handleBrowse}
                        flexShrink={0}
                        size="sm"
                      >
                        {t("DownloadsPage.destModal.browse")}
                      </Button>
                    </HStack>
                  )}
                </Box>
              </Stack>
            </RadioGroup>

            <Text fontSize="sm" color="gray.600">
              {t("DownloadsPage.destModal.fileNamePrefix")} {fileName}
            </Text>

            <Checkbox
              isChecked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            >
              <Text fontSize="sm">{t("DownloadsPage.destModal.remember")}</Text>
            </Checkbox>
          </VStack>
        </ModalBody>
        <ModalFooter>
          <HStack spacing={3}>
            <Button variant="ghost" onClick={onClose}>
              {t("DownloadsPage.destModal.cancel")}
            </Button>
            <Button
              colorScheme="blue"
              onClick={handleConfirm}
              isDisabled={!canConfirm}
            >
              {t("DownloadsPage.destModal.confirm")}
            </Button>
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default DownloadDestinationModal;
