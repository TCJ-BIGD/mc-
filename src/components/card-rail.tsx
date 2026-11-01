import { Box } from "@chakra-ui/react";
import { CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { LuChevronLeft, LuChevronRight } from "react-icons/lu";
import styles from "@/styles/card-rail.module.css";

export type CardState = "active" | "near" | "far";

const SWIPE_THRESHOLD = 56; // px before a drag counts as a swipe
const COPIES = 4; // clones so drags past either end and spin sweeps stay in range

interface CardRailProps<T> {
  items: T[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  renderCard: (item: T, state: CardState, realIndex: number) => ReactNode;
  /** real index to land on after the spin; ignored unless `spinNonce` changes */
  spinTarget?: number | null;
  /** bump this number to trigger a spin */
  spinNonce?: number;
  /** quiet caption shown while spinning (e.g. the search query) */
  caption?: ReactNode;
  ariaLabel?: string;
  /** CSS colour var used for the active dot / accent */
  accentVar?: string;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * A horizontal rail of cards. One card sits centred; neighbours trail off and
 * fade out. Supports drag / swipe / arrow keys, plus a *spin*: a fast forward
 * sweep through the row that decelerates onto a target card.
 *
 * The rail tracks a *virtual* centre `v` that may leave `[0, total)` because
 * the row is cloned `COPIES` times (indices `-total … 3·total-1`). Any shift
 * of `v` by a multiple of `total` renders the identical scene, so settling
 * back into the in-range copy is seamless — as long as that shift happens
 * with the CSS transition disabled (`snapping`).
 */
function CardRail<T>({
  items,
  selectedIndex,
  onSelect,
  renderCard,
  spinTarget,
  spinNonce,
  caption,
  ariaLabel,
  accentVar,
}: CardRailProps<T>) {
  const total = items.length;
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [v, setV] = useState(selectedIndex);
  const [snapping, setSnapping] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<{ x: number; active: boolean; moved: boolean }>({
    x: 0,
    active: false,
    moved: false,
  });
  const rafRef = useRef<number | null>(null);

  // keep `v` pinned to the selected index whenever we're not mid-animation.
  // If `v` is already congruent to the target the shift is invisible and must
  // be instant; otherwise it is a real move and animates normally.
  useEffect(() => {
    if (spinning || dragging || total === 0) return;
    const target = mod(selectedIndex, total);
    setV((prev) => {
      if (prev === target) return prev;
      if (mod(Math.round(prev) - target, total) === 0) {
        setSnapping(true);
        return target;
      }
      return target;
    });
  }, [selectedIndex, spinning, dragging, total]);

  useEffect(() => {
    if (!snapping) return;
    const t = requestAnimationFrame(() => setSnapping(false));
    return () => cancelAnimationFrame(t);
  }, [snapping]);

  // the spin: sweep forward a full revolution + remainder, decelerate onto target
  useEffect(() => {
    if (spinNonce == null || spinTarget == null || total === 0) return;
    if (spinTarget < 0 || spinTarget >= total) return;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (total === 1) {
      onSelect(0);
      return;
    }
    setSpinning(true);
    const baseMod = mod(Math.round(v), total);
    let delta = mod(spinTarget - baseMod, total);
    if (delta === 0) delta = total; // guarantee at least one full revolution
    const start = baseMod;
    const end = baseMod + total + delta; // stays inside [total, 3·total)
    const duration = 1150;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic → fast then settle
      setV(start + (end - start) * eased);
      if (p < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        setSpinning(false);
        setV(end);
        onSelect(spinTarget); // normalize effect snaps v back seamlessly
      }
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
    // `v` is only read once at spin start; intentionally not a dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinNonce]);

  const measureSlotPx = () => {
    const slot = stageRef.current?.querySelector<HTMLElement>("[data-slot]");
    if (!slot) return 1;
    const gap = 24; // --sdcl-space-6
    return slot.offsetWidth + gap;
  };

  /** move to a concrete virtual index (may be a clone) and report the real one */
  const goToVirtual = (next: number) => {
    if (total === 0) return;
    setV(next);
    const real = mod(next, total);
    if (real !== mod(Math.round(v), total)) onSelect(real);
  };

  /** move to a real index via the clone nearest the current centre */
  const goToReal = (index: number) => {
    if (total === 0) return;
    const target = mod(index, total);
    const cur = Math.round(v);
    let best = target;
    for (const rep of [target - total, target, target + total]) {
      if (Math.abs(rep - cur) < Math.abs(best - cur)) best = rep;
    }
    goToVirtual(best);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || total < 2 || spinning) return;
    dragOrigin.current = { x: e.clientX, active: true, moved: false };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best-effort */
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current.active) return;
    const dx = e.clientX - dragOrigin.current.x;
    if (Math.abs(dx) > 6) dragOrigin.current.moved = true;
    setDrag(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current.active) return;
    const dx = e.clientX - dragOrigin.current.x;
    const moved = dragOrigin.current.moved;
    dragOrigin.current.active = false;
    setDragging(false);
    setDrag(0);
    if (!moved) return;
    const slotPx = measureSlotPx();
    const next = Math.round(v + dx / slotPx);
    goToVirtual(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (spinning) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goToReal(Math.round(v) + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goToReal(Math.round(v) - 1);
    }
  };

  const handleCardSelect = (renderIndex: number) => {
    if (dragOrigin.current.moved) return;
    goToVirtual(renderIndex);
  };

  const stateOf = (renderIndex: number): CardState => {
    const distance = Math.abs(renderIndex - v);
    if (distance < 0.5) return "active";
    return distance < 1.5 ? "near" : "far";
  };

  const activeReal = total === 0 ? 0 : mod(Math.round(v), total);

  // render COPIES clones (indices -total … 3·total-1) so drags past either end
  // and spin sweeps always have a slot to land on; a single item needs none
  const lo = total === 1 ? 0 : -total;
  const renderList =
    total === 0
      ? []
      : Array.from(
          { length: total === 1 ? 1 : COPIES * total },
          (_, k) => k + lo
        );

  // DOM child k holds logical index lo+k and sits at track-x k·slot, so
  // centring logical index v means shifting by (v - lo) slots
  const trackStyle: CSSProperties = {
    transform: `translateX(calc(${drag}px - (var(--card-w) + var(--gap)) * ${
      total === 0 ? 0 : v - lo
    } - (var(--card-w) / 2)))`,
    ...(accentVar
      ? ({ ["--card-accent" as string]: accentVar } as CSSProperties)
      : {}),
  };

  return (
    <Box
      ref={stageRef}
      className={styles.stage}
      tabIndex={0}
      role="listbox"
      aria-label={ariaLabel}
      aria-activedescendant={`card-rail-opt-${activeReal}`}
      style={{ cursor: dragging ? "grabbing" : "grab" }}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <Box className={styles.viewport}>
        <Box
          className={styles.track}
          data-spinning={spinning || dragging || snapping}
          style={trackStyle}
        >
          {renderList.map((i) => {
            const realIndex = mod(i, total);
            const item = items[realIndex];
            return (
              <Box key={i} data-slot className={styles.slot}>
                {renderCard(item, stateOf(i), realIndex)}
              </Box>
            );
          })}
        </Box>
      </Box>

      <button
        type="button"
        className={styles.arrow}
        data-dir="prev"
        aria-label="previous"
        disabled={spinning || total < 2}
        onClick={() => goToReal(Math.round(v) - 1)}
      >
        <LuChevronLeft size={16} />
      </button>
      <button
        type="button"
        className={styles.arrow}
        data-dir="next"
        aria-label="next"
        disabled={spinning || total < 2}
        onClick={() => goToReal(Math.round(v) + 1)}
      >
        <LuChevronRight size={16} />
      </button>

      {spinning && caption && (
        <Box className={styles.caption} aria-live="polite">
          {caption}
        </Box>
      )}

      {total > 1 && (
        <Box className={styles.dots}>
          {items.map((_, i) => (
            <button
              key={i}
              type="button"
              className={styles.dot}
              data-active={i === activeReal}
              aria-label={`${i + 1}`}
              disabled={spinning}
              onClick={() => goToReal(i)}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

export default CardRail;
