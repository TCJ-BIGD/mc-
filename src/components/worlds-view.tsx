import {
  Box,
  HStack,
  Image,
  SimpleGrid,
  Tag,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import Empty from "@/components/common/empty";
import { useLauncherConfig } from "@/contexts/config";
import { WorldInfo } from "@/models/instance/world";
import cardStyles from "@/styles/card.module.css";
import { UNIXToISOString, formatRelativeTime } from "@/utils/datetime";

export interface AggregatedWorld extends WorldInfo {
  instanceId: string;
  instanceName: string;
}

interface WorldsViewProps {
  worlds: AggregatedWorld[];
  viewType: string;
}

const WorldsView: React.FC<WorldsViewProps> = ({ worlds, viewType }) => {
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  if (worlds.length === 0) {
    return <Empty withIcon={false} size="sm" />;
  }

  const renderCard = (w: AggregatedWorld) => (
    <Box
      key={`${w.instanceId}/${w.name}`}
      className={cardStyles["card-front"]}
      p={3}
      borderRadius="md"
    >
      <HStack spacing={3} align="center">
        {w.iconSrc ? (
          <Image
            src={w.iconSrc}
            boxSize="40px"
            borderRadius="md"
            objectFit="cover"
            alt={w.name}
          />
        ) : (
          <Box boxSize="40px" borderRadius="md" bg={`${primaryColor}.100`} />
        )}
        <VStack align="flex-start" spacing={0.5} flex="1" minW={0}>
          <Text fontSize="sm" fontWeight="bold" noOfLines={1}>
            {w.name}
          </Text>
          <Text fontSize="xs" className="secondary-text" noOfLines={1}>
            {w.instanceName}
          </Text>
        </VStack>
      </HStack>

      <HStack spacing={1.5} mt={2} flexWrap="wrap">
        <Tag size="sm" colorScheme={primaryColor} variant="subtle">
          {t(`InstanceWorldsPage.worldList.gamemode.${w.gamemode}`)}
        </Tag>
        {w.difficulty && (
          <Tag size="sm" variant="outline">
            {t(`InstanceWorldsPage.worldList.difficulty.${w.difficulty}`)}
          </Tag>
        )}
      </HStack>

      <Text fontSize="xs" className="secondary-text" mt={2}>
        {`${t("InstanceWorldsPage.worldList.lastPlayedAt")} ${formatRelativeTime(
          UNIXToISOString(w.lastPlayedAt),
          t
        )}`}
      </Text>
    </Box>
  );

  if (viewType === "list") {
    return (
      <VStack align="stretch" spacing={2}>
        {worlds.map(renderCard)}
      </VStack>
    );
  }

  return (
    <SimpleGrid columns={{ base: 1, lg: 2, xl: 3 }} gap={3} w="100%">
      {worlds.map(renderCard)}
    </SimpleGrid>
  );
};

export default WorldsView;
