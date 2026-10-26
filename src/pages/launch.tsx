import { Box, HStack } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import HomeWidgetContainer from "@/components/extension/home-widget-container";
import LaunchHero from "@/components/launch-hero";
import GrassMascot from "@/components/special/grass-mascot";

const LaunchPage = () => {
  const layoutRef = useRef<HTMLDivElement>(null);
  const [maxWidgetWidth, setMaxWidgetWidth] = useState<number>(550);

  useEffect(() => {
    const layoutEl = layoutRef.current;
    if (!layoutEl) return;

    const updateMaxWidgetWidth = () => {
      const spacing = 36; // main layout padding + spacing
      const minHeroWidth = 20 * 16;
      const available = layoutEl.clientWidth - minHeroWidth - spacing;
      setMaxWidgetWidth(Math.max(0, available));
    };

    updateMaxWidgetWidth();
    const observer = new ResizeObserver(updateMaxWidgetWidth);
    observer.observe(layoutEl);
    return () => observer.disconnect();
  }, []);

  return (
    <HStack
      ref={layoutRef}
      align="stretch"
      h="100%"
      spacing={3}
      position="relative"
    >
      <HomeWidgetContainer maxWidth={maxWidgetWidth} />

      <Box flex="1" minW="20rem" minH={0}>
        <LaunchHero />
      </Box>

      {/* 3D grass block + frog mascot sitting on top, overlapping the side
          navigation. The mascot is draggable and has a little physics. */}
      <GrassMascot />
    </HStack>
  );
};

export default LaunchPage;
