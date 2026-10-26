import { Box, Flex, Text, Badge } from "@chakra-ui/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import SkinPreview from "@/components/skin-preview";
import { useGlobalData } from "@/contexts/global-data";
import { PlayerType, TextureType } from "@/enums/account";
import { base64ImgSrc } from "@/utils/string";
import styles from "@/styles/launch-hero.module.css";

// built-in preset skin shown before any player is selected
const DEFAULT_SKIN_SRC = "/images/skins/steve.png";

const SkinShowcase = () => {
  const { t } = useTranslation();
  const { selectedPlayer } = useGlobalData();
  const [isCapeVisible, setIsCapeVisible] = useState<boolean>(true);

  const isOfficial = selectedPlayer?.playerType === PlayerType.Microsoft;
  const skinTexture = selectedPlayer?.textures?.find(
    (texture) => texture.textureType === TextureType.Skin
  );
  const capeTexture = selectedPlayer?.textures?.find(
    (texture) => texture.textureType === TextureType.Cape
  );
  const name = selectedPlayer?.name ?? t("LaunchPage.Text.noSelectedPlayer");

  return (
    <Box className={styles.skinCard}>
      <SkinPreview
        skinSrc={
          skinTexture ? base64ImgSrc(skinTexture.image) : DEFAULT_SKIN_SRC
        }
        capeSrc={
          capeTexture ? base64ImgSrc(capeTexture.image) : undefined
        }
        width={208}
        height={292}
        animation="idle"
        isCapeVisible={isCapeVisible}
        onCapeVisibilityChange={setIsCapeVisible}
        showControlBar
      />
      <Flex className={styles.skinMeta} align="center" justify="center" gap={2}>
        <Text className={styles.skinName} noOfLines={1}>
          {name}
        </Text>
        {isOfficial && (
          <Badge className={styles.skinBadge} variant="solid">
            正版账号
          </Badge>
        )}
      </Flex>
    </Box>
  );
};

export default SkinShowcase;
