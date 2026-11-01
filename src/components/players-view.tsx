import { Box, BoxProps, HStack, Radio, RadioGroup } from "@chakra-ui/react";
import Empty from "@/components/common/empty";
import { OptionItemGroup } from "@/components/common/option-item";
import PlayerAvatar from "@/components/player-avatar";
import PlayerCardCarousel from "@/components/player-card-carousel";
import PlayerMenu from "@/components/player-menu";
import { useLauncherConfig } from "@/contexts/config";
import { Player } from "@/models/account";
import { generatePlayerDesc } from "@/utils/account";

interface PlayersViewProps extends BoxProps {
  players: Player[];
  selectedPlayer: Player | undefined;
  viewType: string;
  showDesc?: boolean;
  onSelectPlayer?: (player: Player) => void;
  onSelectCallback?: () => void;
  withMenu?: boolean;
}

const PlayersView: React.FC<PlayersViewProps> = ({
  players,
  selectedPlayer,
  viewType,
  showDesc = true,
  onSelectPlayer,
  onSelectCallback = () => {},
  withMenu = true,
  ...boxProps
}) => {
  const { config, update } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const handleSelectPlayer = (player: Player) => {
    if (onSelectPlayer) {
      onSelectPlayer(player);
    } else {
      update("states.shared.selectedPlayerId", player.id);
    }
    onSelectCallback();
  };

  const listItems = players.map((player) => ({
    title: player.name,
    description: showDesc ? generatePlayerDesc(player, true) : undefined,
    prefixElement: (
      <HStack spacing={2.5}>
        <Radio
          value={player.id}
          onClick={() => handleSelectPlayer(player)}
          colorScheme={primaryColor}
        />
        <PlayerAvatar avatar={player.avatar} boxSize="32px" objectFit="cover" />
      </HStack>
    ),
    ...(withMenu
      ? {}
      : {
          isFullClickZone: true,
          onClick: () => handleSelectPlayer(player),
        }),
    children: withMenu ? (
      <PlayerMenu player={player} variant="buttonGroup" />
    ) : (
      <></>
    ),
  }));

  return (
    <Box display="flex" flexDir="column" flex="1" minH={0} {...boxProps}>
      {players.length > 0 ? (
        viewType === "list" ? (
          <RadioGroup value={selectedPlayer?.id}>
            <OptionItemGroup items={listItems} />
          </RadioGroup>
        ) : (
          <PlayerCardCarousel
            players={players}
            selectedPlayer={selectedPlayer}
            showDesc={showDesc}
            withMenu={withMenu}
            onSelect={handleSelectPlayer}
          />
        )
      ) : (
        <Empty withIcon={false} size="sm" />
      )}
    </Box>
  );
};

export default PlayersView;
