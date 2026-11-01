import { Box, Flex, Text, VStack } from "@chakra-ui/react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { MascotStage } from "@/components/special/frog3d/stage";
import { getBlockSkin, getFrogSkin } from "@/components/special/mascot-skins";
import styles from "@/styles/startup-splash.module.css";

// The cold-open splash shown while the backend config is loading. It reuses the
// exact same 3D mascot the app renders on the launch page, so the first frame
// the user sees already belongs to the product — not a generic spinner.
//
// The frog's idle life (wander, breathe, blink, occasional hop) is driven
// entirely by the stage itself, so this component only has to mount the canvas,
// centre the model, and overlay the branded wordmark + loading bar.
const StartupSplash = () => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resizeRaf = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let stage: MascotStage | null = null;
    let cancelled = false;
    let onResize: (() => void) | null = null;

    void import("@/components/special/frog3d/stage").then((mod) => {
      if (cancelled || !canvasRef.current) return;
      stage = new mod.MascotStage(
        canvasRef.current,
        getFrogSkin("temperate"),
        getBlockSkin("grass")
      );

      // Centre the whole mascot (block + frog) inside its canvas. The stage
      // places the block's *top* face on the anchor, so we measure the combined
      // bounding box once and shift the anchor by the offset to true centre.
      const recenter = () => {
        if (!stage) return;
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        stage.setZoom(1.12);
        stage.setAnchor({ x: w / 2, y: h / 2 });
        const b = stage.bounds();
        const cx =
          (b.block.left + b.block.right + b.frog.left + b.frog.right) / 4;
        const cy =
          (b.block.top + b.block.bottom + b.frog.top + b.frog.bottom) / 4;
        stage.setAnchor({
          x: w / 2 + (w / 2 - cx),
          y: h / 2 + (h / 2 - cy),
        });
      };

      recenter();
      // One more pass after layout settles so late DPR / font shifts don't bias it.
      resizeRaf.current = window.setTimeout(recenter, 80);
      onResize = recenter;
      window.addEventListener("resize", onResize);
    });

    return () => {
      cancelled = true;
      if (resizeRaf.current) window.clearTimeout(resizeRaf.current);
      if (onResize) window.removeEventListener("resize", onResize);
      stage?.dispose();
    };
  }, []);

  return (
    <Flex
      direction="column"
      align="center"
      justify="center"
      className={styles.splash}
    >
      <Box className={styles.stage}>
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden />
      </Box>
      <VStack spacing={1} align="center" className={styles.brand}>
        <Text className={styles.eyebrow}>SDCL</Text>
        <Text className={styles.tagline}>
          {t("Splash.loading", { defaultValue: "正在启动…" })}
        </Text>
        <Box className={styles.bar} aria-hidden>
          <Box className={styles.barFill} />
        </Box>
      </VStack>
    </Flex>
  );
};

export default StartupSplash;
