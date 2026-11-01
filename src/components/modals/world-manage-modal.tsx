import {
  Button,
  HStack,
  Image,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
} from "@chakra-ui/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useRouter } from "next/router";
import React from "react";
import { useTranslation } from "react-i18next";
import { LuArrowRight, LuFolderOpen } from "react-icons/lu";
import { AggregatedWorld } from "@/components/worlds-view";
import { useLauncherConfig } from "@/contexts/config";
import { UNIXToISOString, formatRelativeTime } from "@/utils/datetime";

interface WorldManageModalProps {
  world: AggregatedWorld;
  isOpen: boolean;
  onClose: () => void;
}

const InfoRow: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <HStack justify="space-between" w="100%" spacing={4}>
    <Text fontSize="sm" color="var(--sdcl-ink-500)">
      {label}
    </Text>
    <Text
      fontSize="sm"
      fontWeight="600"
      color="var(--sdcl-ink-800)"
      noOfLines={1}
    >
      {value}
    </Text>
  </HStack>
);

const WorldManageModal: React.FC<WorldManageModalProps> = ({
  world,
  isOpen,
  onClose,
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const goToInstance = () => {
    onClose();
    router.push({
      pathname: "/accounts/instances/details/[id]",
      query: { id: world.instanceId },
    });
  };

  const gamemode = t(
    `InstanceWorldsPage.worldList.gamemode.${world.gamemode}`,
    world.gamemode
  );
  const difficulty = world.difficulty
    ? t(
        `InstanceWorldsPage.worldList.difficulty.${world.difficulty}`,
        world.difficulty
      )
    : "—";
  const lastPlayed = `${formatRelativeTime(
    UNIXToISOString(world.lastPlayedAt),
    t
  )}`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      returnFocusOnClose={false}
    >
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>世界管理</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <VStack align="stretch" spacing={4}>
            <HStack spacing={3} align="center">
              {world.iconSrc ? (
                <Image
                  src={convertFileSrc(world.iconSrc)}
                  boxSize="44px"
                  borderRadius="md"
                  objectFit="cover"
                  alt={world.name}
                />
              ) : (
                <Text
                  boxSize="44px"
                  borderRadius="md"
                  bg={`${primaryColor}.100`}
                  display="flex"
                  alignItems="center"
                  justifyContent="center"
                  fontSize="xl"
                  fontWeight="bold"
                  color={`${primaryColor}.500`}
                >
                  {world.name.slice(0, 1).toUpperCase()}
                </Text>
              )}
              <VStack align="flex-start" spacing={0} minW={0}>
                <Text fontSize="md" fontWeight="bold" noOfLines={1}>
                  {world.name}
                </Text>
                <Text fontSize="xs" color="var(--sdcl-ink-500)" noOfLines={1}>
                  {world.instanceName}
                </Text>
              </VStack>
            </HStack>

            <VStack align="stretch" spacing={2} px={1}>
              <InfoRow label="游戏模式" value={gamemode} />
              <InfoRow label="难度" value={difficulty} />
              <InfoRow label="最近游玩" value={lastPlayed} />
            </VStack>

            <Text fontSize="xs" color="var(--sdcl-ink-500)" px={1}>
              模组与游戏版本等配置请在顶部「实例管理」中调整。
            </Text>
          </VStack>
        </ModalBody>
        <ModalFooter gap={3}>
          <Button
            leftIcon={<LuFolderOpen />}
            variant="outline"
            flex={1}
            onClick={() => revealItemInDir(world.dirPath)}
          >
            打开文件夹
          </Button>
          <Button
            rightIcon={<LuArrowRight />}
            colorScheme={primaryColor}
            flex={1}
            onClick={goToInstance}
          >
            前往实例管理
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default WorldManageModal;
