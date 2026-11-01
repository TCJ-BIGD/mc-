import { Box } from "@chakra-ui/react";
import { CSSProperties, useRef, useState } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import PlayerCard, { PlayerCardState } from "@/components/player-card";
import { useLauncherConfig } from "@/contexts/config";
import { Player } from "@/models/account";
import styles from "@/styles/player-card.module.css";

const SWIPE_THRESHOLD = 56; // px before a drag counts as a swipe

interface PlayerCardCarouselProps {
  players: Player[];
  selectedPlayer: Player | undefined;
  showDesc?: boolean;
  withMenu?: boolean;
  onSelect: (player: Player) => void;
}

/**
 * One card at a time, dead centre. Dragging (or swiping, or the arrow keys)
 * slides the row; the cards on either side fade out instead of being cut.
 */
const PlayerCardCarousel: React.FC<PlayerCardCarouselProps> = ({
  players,
  selectedPlayer,
  showDesc = true,
  withMenu = true,
  onSelect,
}) => {
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const activeIndex = Math.max(
    0,
    players.findIndex((player) => player.id === selectedPlayer?.id)
  );

  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef<{
    x: number;
    active: boolean;
    moved: boolean;
    pointerId: number | null;
  }>({
    x: 0,
    active: false,
    moved: false,
    pointerId: null,
  });

  const goTo = (index: number) => {
    const next = players[index];
    if (next && next.id !== selectedPlayer?.id) onSelect(next);
  };

  const handleCardSelect = (player: Player) => {
    // a drag that ends on a card must not be read as a click
    if (dragOrigin.current.moved) return;
    if (player.id !== selectedPlayer?.id) onSelect(player);
  };

  // NOTE: we must NOT call setPointerCapture on pointerdown. The stage is the
  // capture target, so doing it here retargets the click event to the stage and
  // swallows the arrow / dot / card clicks (a known Pointer Events gotcha).
  // Instead we capture lazily only once a real drag is detected.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || players.length < 2) return;
    dragOrigin.current = {
      x: e.clientX,
      active: true,
      moved: false,
      pointerId: e.pointerId,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current.active) return;
    const dx = e.clientX - dragOrigin.current.x;
    if (!dragOrigin.current.moved && Math.abs(dx) > 6) {
      dragOrigin.current.moved = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(
          dragOrigin.current.pointerId as number
        );
      } catch {
        // capture is best-effort; dragging still works without it
      }
    }
    if (dragOrigin.current.moved) setDrag(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current.active) return;
    const dx = e.clientX - dragOrigin.current.x;
    dragOrigin.current.active = false;
    dragOrigin.current.pointerId = null;
    setDragging(false);
    setDrag(0);

    if (dx <= -SWIPE_THRESHOLD) goTo(activeIndex + 1);
    else if (dx >= SWIPE_THRESHOLD) goTo(activeIndex - 1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(activeIndex + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(activeIndex - 1);
    }
  };

  const stateOf = (index: number): PlayerCardState => {
    const distance = Math.abs(index - activeIndex);
    if (distance === 0) return "active";
    return distance === 1 ? "near" : "far";
  };

  return (
    <Box
      className={styles.stage}
      tabIndex={0}
      role="listbox"
      aria-label={selectedPlayer?.name}
      style={
        {
          "--card-accent": `var(--chakra-colors-${primaryColor}-500)`,
          cursor: dragging ? "grabbing" : "grab",
        } as CSSProperties
      }
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <Box className={styles.viewport}>
        <Box
          className={styles.track}
          data-dragging={dragging}
          style={{
            transform: `translateX(calc(${drag}px - (var(--card-w) + var(--gap)) * ${activeIndex} - (var(--card-w) / 2)))`,
          }}
        >
          {players.map((player, index) => (
            <PlayerCard
              key={player.id}
              player={player}
              state={stateOf(index)}
              showDesc={showDesc}
              withMenu={withMenu}
              onSelect={() => handleCardSelect(player)}
            />
          ))}
        </Box>
      </Box>

      <button
        type="button"
        className={styles.arrow}
        data-dir="prev"
        aria-label="previous"
        disabled={activeIndex === 0}
        onClick={() => goTo(activeIndex - 1)}
      >
        <LuChevronLeft size={16} />
      </button>
      <button
        type="button"
        className={styles.arrow}
        data-dir="next"
        aria-label="next"
        disabled={activeIndex >= players.length - 1}
        onClick={() => goTo(activeIndex + 1)}
      >
        <LuChevronRight size={16} />
      </button>

      {players.length > 1 && (
        <Box className={styles.dots}>
          {players.map((player, index) => (
            <button
              key={player.id}
              type="button"
              className={styles.dot}
              data-active={index === activeIndex}
              aria-label={player.name}
              onClick={() => goTo(index)}
            />
          ))}
        </Box>
      )}
    </Box>
  );
};

export default PlayerCardCarousel;
