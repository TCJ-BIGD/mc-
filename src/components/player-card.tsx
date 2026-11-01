import { Box, Text } from "@chakra-ui/react";
import PlayerAvatar from "@/components/player-avatar";
import PlayerMenu from "@/components/player-menu";
import { PlayerType } from "@/enums/account";
import { Player } from "@/models/account";
import styles from "@/styles/player-card.module.css";
import { generatePlayerDesc } from "@/utils/account";

export type PlayerCardState = "active" | "near" | "far";

interface PlayerCardProps {
  player: Player;
  state: PlayerCardState;
  showDesc?: boolean;
  withMenu?: boolean;
  onSelect: () => void;
}

const PlayerCard: React.FC<PlayerCardProps> = ({
  player,
  state,
  showDesc = true,
  withMenu = true,
  onSelect,
}) => {
  return (
    <Box
      className={styles.card}
      data-state={state}
      role="option"
      aria-selected={state === "active"}
      aria-label={player.name}
      onClick={onSelect}
    >
      {withMenu && (
        <Box className={styles.menu} onClick={(e) => e.stopPropagation()}>
          <PlayerMenu
            player={player}
            withFriendsButton={player.playerType === PlayerType.Microsoft}
          />
        </Box>
      )}

      <Box className={styles.body}>
        {showDesc && (
          <Text
            className={styles.eyebrow}
            title={generatePlayerDesc(player, true)}
          >
            {generatePlayerDesc(player, false)}
          </Text>
        )}

        <Box className={styles.portrait}>
          <PlayerAvatar avatar={player.avatar} className={styles.avatar} />
        </Box>

        <Box className={styles.footer}>
          <span className={styles.divider} />
          <Text className={styles.name} title={player.name}>
            {player.name}
          </Text>
          <Text className={styles.serial}>
            {(player.uuid || player.id).slice(0, 8)}
          </Text>
        </Box>
      </Box>
    </Box>
  );
};

export default PlayerCard;
