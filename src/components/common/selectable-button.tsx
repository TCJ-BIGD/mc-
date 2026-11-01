import { Button, ButtonProps, useColorModeValue } from "@chakra-ui/react";
import React from "react";

interface SelectableButtonProps extends ButtonProps {
  isSelected?: boolean;
  bgColorScheme?: string;
}

// SDCL signature: the selected entry flips to ink black with white text and a
// blue hairline, so the active item reads instantly against the light shell.
const SelectableButton: React.FC<SelectableButtonProps> = ({
  isSelected = false,
  children,
  ...props
}) => {
  const hoverBg = useColorModeValue(
    "rgba(37, 99, 235, 0.08)",
    "rgba(59, 130, 246, 0.1)"
  );
  const activeBg = useColorModeValue(
    "rgba(37, 99, 235, 0.14)",
    "rgba(59, 130, 246, 0.16)"
  );

  return (
    <Button
      variant="ghost"
      data-selected={isSelected ? "true" : undefined}
      bg={isSelected ? "#000000" : "transparent"}
      color={isSelected ? "white" : undefined}
      borderWidth="1px"
      borderColor={isSelected ? "rgba(59, 130, 246, 0.45)" : "transparent"}
      boxShadow={isSelected ? "0 0 14px rgba(59, 130, 246, 0.2)" : "none"}
      borderRadius="4px"
      textAlign="left"
      justifyContent="flex-start"
      overflow="hidden"
      _hover={{
        bg: isSelected ? "#0a0a0a" : hoverBg,
        borderColor: isSelected
          ? "rgba(59, 130, 246, 0.7)"
          : "rgba(59, 130, 246, 0.16)",
      }}
      _active={{
        bg: isSelected ? "#000000" : activeBg,
      }}
      {...props}
    >
      {children}
    </Button>
  );
};

export default SelectableButton;
