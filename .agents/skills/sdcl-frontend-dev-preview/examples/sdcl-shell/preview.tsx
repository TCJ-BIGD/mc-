import { Box, Flex, useColorMode } from "@chakra-ui/react";
import { useEffect } from "react";
import LaunchPage from "@/pages/launch";
import SideNav from "@/components/side-nav";

export default function Preview() {
  const { colorMode, setColorMode } = useColorMode();

  // the preview always opens in the dark shell so the theme can be judged
  useEffect(() => {
    if (colorMode !== "dark") {
      setColorMode("dark");
    }
    // the preview harness has no ColorModeScript, so mirror the attribute that
    // the real app sets on <html>
    document.documentElement.setAttribute("data-theme", colorMode);
  }, [colorMode, setColorMode]);

  return (
    <Box
      position="fixed"
      inset={0}
      overflow="hidden"
      bgColor="#0b1220"
      backgroundImage="url(/images/backgrounds/SDCL-dark.svg)"
      backgroundSize="cover"
      backgroundPosition="center"
    >
      <Box
        className="sdcl-ambient"
        position="absolute"
        inset={0}
        pointerEvents="none"
      />
      <Flex position="relative" gap={0} h="100%" align="stretch">
        <SideNav />
        <Box flex="1" minW={0} minH={0} p={3} pt={2} display="flex">
          <Box flex="1" minW={0} minH={0}>
            <LaunchPage />
          </Box>
        </Box>
      </Flex>
    </Box>
  );
}
