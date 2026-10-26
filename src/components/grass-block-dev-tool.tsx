import { Box, BoxProps, Tooltip } from "@chakra-ui/react";
import { useRouter } from "next/router";
import React from "react";
import { isDev } from "@/utils/env";

interface GrassBlockDevToolProps extends Omit<BoxProps, "onClick"> {}

// A Minecraft-style grass block reimagined in SDCL's scheme-A colour language:
// deep teal surfaces with neon-mint accents, embedded at the bottom of the side
// navigation so it visually bridges the nav bar and the main content area.
const GrassBlockDevTool: React.FC<GrassBlockDevToolProps> = (props) => {
  const router = useRouter();
  const label = isDev ? "开发者工具" : "SDCL";

  const handleClick = () => {
    if (isDev) {
      router.push("/settings/dev");
    }
  };

  return (
    <Tooltip label={label} placement="right" hasArrow>
      <Box
        as="button"
        type="button"
        aria-label={label}
        onClick={handleClick}
        cursor={isDev ? "pointer" : "default"}
        boxSize="48px"
        borderRadius="8px"
        position="relative"
        flexShrink={0}
        border="1px solid"
        borderColor="rgba(95, 255, 191, 0.35)"
        bgGradient="linear(to-b, #134D4D 0%, #0B3A3A 55%, #0B3A3A 55%, #061E1E 100%)"
        boxShadow="
          0 0 0 1px rgba(95, 255, 191, 0.08),
          0 0 14px rgba(95, 255, 191, 0.22),
          inset 0 1px 0 rgba(95, 255, 191, 0.28)"
        transition="transform .15s ease, box-shadow .15s ease, filter .15s ease"
        _hover={
          isDev
            ? {
                transform: "translateY(-2px)",
                boxShadow:
                  "0 0 0 1px rgba(95, 255, 191, 0.12), 0 0 22px rgba(95, 255, 191, 0.38), inset 0 1px 0 rgba(95, 255, 191, 0.36)",
                filter: "brightness(1.06)",
              }
            : undefined
        }
        _active={
          isDev
            ? {
                transform: "translateY(1px)",
                boxShadow:
                  "0 0 0 1px rgba(95, 255, 191, 0.06), 0 0 8px rgba(95, 255, 191, 0.18), inset 0 1px 0 rgba(95, 255, 191, 0.18)",
                filter: "brightness(0.96)",
              }
            : undefined
        }
        {...props}
      >
        {/* Top face highlight line */}
        <Box
          position="absolute"
          top="0"
          left="0"
          right="0"
          height="55%"
          borderRadius="8px 8px 0 0"
          pointerEvents="none"
          bgGradient="linear(to-b, rgba(95,255,191,0.18) 0%, transparent 60%)"
        />

        {/* Side shading line */}
        <Box
          position="absolute"
          top="55%"
          left="0"
          right="0"
          height="1px"
          bg="rgba(0, 0, 0, 0.36)"
          pointerEvents="none"
        />

        {/* Grass / mint speckles */}
        <Box
          position="absolute"
          boxSize="5px"
          borderRadius="1px"
          bg="#5FFFBF"
          top="7px"
          left="9px"
          opacity={0.9}
          boxShadow="0 0 4px rgba(95,255,191,0.65)"
        />
        <Box
          position="absolute"
          boxSize="4px"
          borderRadius="1px"
          bg="#7BFFCB"
          top="16px"
          left="31px"
          opacity={0.85}
          boxShadow="0 0 3px rgba(95,255,191,0.55)"
        />
        <Box
          position="absolute"
          boxSize="6px"
          borderRadius="1px"
          bg="#4BF2AD"
          top="11px"
          left="20px"
          opacity={0.8}
          boxShadow="0 0 4px rgba(95,255,191,0.5)"
        />
        <Box
          position="absolute"
          boxSize="3px"
          borderRadius="1px"
          bg="#5FFFBF"
          top="6px"
          left="34px"
          opacity={0.75}
        />

        {/* Soil / side texture speckles */}
        <Box
          position="absolute"
          boxSize="3px"
          borderRadius="1px"
          bg="rgba(0, 0, 0, 0.35)"
          top="34px"
          left="12px"
        />
        <Box
          position="absolute"
          boxSize="3px"
          borderRadius="1px"
          bg="rgba(0, 0, 0, 0.35)"
          top="40px"
          left="28px"
        />
        <Box
          position="absolute"
          boxSize="3px"
          borderRadius="1px"
          bg="rgba(0, 0, 0, 0.3)"
          top="42px"
          left="17px"
        />
      </Box>
    </Tooltip>
  );
};

export default GrassBlockDevTool;
