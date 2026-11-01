import { useEffect, useRef } from "react";
import styles from "@/styles/boot-logo.module.css";

// Cold-boot logo animation. Choreography (mirrors the brand brief):
//   1. a single thick vertical black bar grows in the centre
//   2. it splits into two bars that slide apart left/right, fast then slow
//   3. "SDCL" is wiped in between the bars as they move
//   4. the two bars stop, rotate 90° clockwise and a third bar appears → three lines
//   5. the three lines cross-fade into the real hexagon logo (three black edges
//      on a white card) which then shrinks down to the app icon
// Pure SVG + CSS so it renders identically everywhere (no WebGL needed).
const BootLogo = ({ onComplete }: { onComplete?: () => void }) => {
  // Keep the callback in a ref so the completion timer is armed exactly once on
  // mount and is not reset by parent re-renders (the gate can re-render freely).
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const id = window.setTimeout(() => onCompleteRef.current?.(), 4200);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className={styles.boot}>
      <svg
        className={styles.svg}
        viewBox="0 0 480 480"
        role="img"
        aria-label="SDCL"
      >
        {/* split bars + third line, rotating as a group */}
        <g className={styles.barsGroup}>
          <rect
            className={`${styles.bar} ${styles.barLeft}`}
            x={233}
            y={145}
            width={14}
            height={190}
            rx={7}
          />
          <rect
            className={`${styles.bar} ${styles.barRight}`}
            x={247}
            y={145}
            width={14}
            height={190}
            rx={7}
          />
          <rect
            className={`${styles.bar} ${styles.barThird}`}
            x={233}
            y={145}
            width={14}
            height={190}
            rx={7}
          />
        </g>

        {/* brand wordmark revealed left→right as the bars part */}
        <text
          className={styles.word}
          x={240}
          y={270}
          textAnchor="middle"
          fontSize={78}
          fontWeight={800}
          letterSpacing={6}
        >
          SDCL
        </text>

        {/* the real logo, scaled down at the end */}
        <g className={styles.logoWrap}>
          <g transform="translate(120,120) scale(1.875)">
            <rect className={styles.card} width={128} height={128} rx={30} />
            {/* white edges (invisible on the white card, kept for fidelity) */}
            <g
              className={styles.edge}
              stroke="#ffffff"
              strokeWidth={6}
              strokeLinecap="round"
              fill="none"
            >
              <path d="M64 16 L105.6 40" pathLength={1} />
              <path d="M105.6 88 L64 112" pathLength={1} />
              <path d="M22.4 88 L22.4 40" pathLength={1} />
            </g>
            {/* the three signature black edges */}
            <g
              className={styles.edge}
              stroke="#000000"
              strokeWidth={6}
              strokeLinecap="round"
              fill="none"
            >
              <path d="M64 16 L22.4 40" pathLength={1} />
              <path d="M105.6 40 L105.6 88" pathLength={1} />
              <path d="M64 112 L22.4 88" pathLength={1} />
            </g>
            <text
              className={styles.logoText}
              x={64}
              y={78}
              fontSize={40}
              fontWeight={800}
              letterSpacing={-1}
              textAnchor="middle"
            >
              SD
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
};

export default BootLogo;
