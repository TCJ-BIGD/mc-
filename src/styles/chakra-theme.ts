import { extendTheme } from "@chakra-ui/react";
import { mode } from "@chakra-ui/theme-tools";

// SDCL design language: white / light-blue surfaces with a saturated blue accent.
const blueScale = {
  50: "#EFF6FF",
  100: "#DBEAFE",
  200: "#BFDBFE",
  300: "#93C5FD",
  400: "#60A5FA",
  500: "#3B82F6",
  600: "#2563EB",
  700: "#1D4ED8",
  800: "#1E40AF",
  900: "#1E3A8A",
};

const subtleButtonVariant = (props: any) => ({
  bg: mode(`${props.colorScheme}.100`, `${props.colorScheme}.700`)(props),
  color: mode(`${props.colorScheme}.700`, `${props.colorScheme}.100`)(props),
  _hover: {
    bg: mode(`${props.colorScheme}.200`, `${props.colorScheme}.600`)(props),
  },
  _active: {
    bg: mode(`${props.colorScheme}.300`, `${props.colorScheme}.500`)(props),
  },
  _disabled: {
    bg: mode(`${props.colorScheme}.100`, `${props.colorScheme}.700`)(props),
    color: mode(`${props.colorScheme}.500`, `${props.colorScheme}.300`)(props),
    cursor: "not-allowed",
    opacity: 0.6,
    _hover: {
      bg: mode(
        `${props.colorScheme}.100 !important`,
        `${props.colorScheme}.700 !important`
      )(props),
    },
    _active: {
      bg: mode(
        `${props.colorScheme}.100 !important`,
        `${props.colorScheme}.700 !important`
      )(props),
    },
  },
});

const customGraySolidButtonTheme = {
  bg: "gray.600",
  color: "white",
  _hover: { bg: "gray.700" },
  _active: { bg: "gray.800" },
  _focus: { boxShadow: "none" },
  _disabled: {
    bg: "gray.500",
    color: "gray.300",
    cursor: "not-allowed",
    opacity: 0.6,
    _hover: {
      bg: "gray.500 !important",
    },
    _active: {
      bg: "gray.500 !important",
    },
  },
};

/*
 * Solid buttons for every other colour scheme.
 *
 * Chakra's default solid fill is `${colorScheme}.500`, which puts white label
 * text at roughly 3.5–4:1 — below the 4.5:1 body-text bar of WCAG 2.1
 * SC 1.4.3. Stepping one stop down (`.600` fill / `.700` hover / `.800`
 * pressed) buys the missing contrast without changing the hue.
 */
const genericSolidButtonTheme = (props: any) => {
  const c = props.colorScheme;
  return {
    bg: `${c}.600`,
    color: "white",
    _hover: {
      bg: `${c}.700`,
      _disabled: { bg: `${c}.600` },
    },
    _active: {
      bg: `${c}.800`,
      _disabled: { bg: `${c}.600` },
    },
  };
};

// Primary actions are a saturated blue with a soft blue glow.
const primarySolidButtonTheme = {
  bg: "#2563EB",
  color: "white",
  borderWidth: "1px",
  borderColor: "#3B82F6",
  boxShadow: "0 4px 14px rgba(37, 99, 235, 0.28)",
  _hover: {
    bg: "#1D4ED8",
    borderColor: "#60A5FA",
    boxShadow: "0 6px 20px rgba(37, 99, 235, 0.38)",
    _disabled: {
      bg: "#93C5FD",
      borderColor: "#93C5FD",
      boxShadow: "none",
    },
  },
  _active: {
    bg: "#1E40AF",
    borderColor: "#93C5FD",
    boxShadow: "0 2px 8px rgba(37, 99, 235, 0.4)",
  },
  _disabled: {
    bg: "#BFDBFE",
    color: "white",
    borderColor: "#BFDBFE",
    boxShadow: "none",
    cursor: "not-allowed",
    opacity: 0.8,
    _hover: {
      bg: "#BFDBFE !important",
      borderColor: "#BFDBFE !important",
    },
    _active: {
      bg: "#BFDBFE !important",
    },
  },
};

const darkSurfaceStyle = {
  borderWidth: "1px",
  borderColor: "rgba(59, 130, 246, 0.16)",
  bg: "#0E1628",
  boxShadow: "0 18px 44px rgba(0, 0, 0, 0.55)",
};

const chakraExtendTheme = extendTheme({
  config: {
    initialColorMode: "light",
    useSystemColorMode: false,
  },
  colors: {
    blue: blueScale,
  },
  shadows: {
    outline: "0 0 0 3px rgba(59, 130, 246, 0.45)",
  },
  components: {
    Alert: {
      baseStyle: {
        container: {
          paddingY: 2,
        },
        title: {
          fontSize: "sm",
        },
        description: {
          fontSize: "xs-sm",
          lineHeight: 4,
        },
        icon: {
          alignSelf: "center",
        },
      },
    },
    Button: {
      baseStyle: {
        fontWeight: "600",
        letterSpacing: "0.01em",
        borderRadius: "4px",
      },
      defaultProps: {
        size: "sm",
      },
      variants: {
        subtle: subtleButtonVariant,
        solid: (props: any) => {
          if (props.colorScheme === "gray") return customGraySolidButtonTheme;
          if (props.colorScheme === "blue") return primarySolidButtonTheme;
          return genericSolidButtonTheme(props);
        },
      },
    },
    Card: {
      baseStyle: {
        container: {
          borderRadius: "6px",
        },
      },
    },
    Checkbox: {
      defaultProps: {
        colorScheme: "teal",
        size: "sm",
      },
    },
    Divider: {
      baseStyle: {
        borderColor: "var(--sdcl-hairline)",
        opacity: 1,
      },
    },
    Radio: {
      defaultProps: {
        colorScheme: "teal",
        size: "sm",
      },
    },
    FormLabel: {
      baseStyle: {
        fontSize: "sm",
      },
    },
    Input: {
      defaultProps: {
        size: "sm",
      },
    },
    Menu: {
      baseStyle: {
        groupTitle: {
          fontSize: "xs",
        },
        list: {
          minWidth: "auto",
          py: 1,
          borderWidth: "1px",
          borderColor: "blackAlpha.100",
          borderRadius: "4px",
          _dark: {
            bg: "#0E1628",
            borderColor: "rgba(59, 130, 246, 0.18)",
          },
        },
      },
    },
    Modal: {
      baseStyle: {
        dialog: {
          borderRadius: "6px",
          _dark: {
            ...darkSurfaceStyle,
          },
          header: {
            fontSize: "md",
            paddingLeft: 4,
            paddingRight: 8, // reserve space for close button (issue#1312)
            paddingTop: 3,
            paddingBottom: 2,
            userSelect: "none",
            cursor: "default",
          },
          footer: {
            fontSize: "sm",
            gap: 3,
            marginTop: "auto",
            paddingX: 4,
            paddingTop: 2,
            paddingBottom: 4,
            userSelect: "none",
          },
        },
        closeButton: {
          top: 2,
          right: 2,
          width: 6,
          height: 6,
          fontSize: "2xs",
        },
        body: {
          fontSize: "sm",
          paddingX: 4,
          userSelect: "none",
        },
      },
      defaultProps: {
        isCentered: true,
      },
    },
    Popover: {
      baseStyle: {
        content: {
          boxShadow: "0 18px 44px rgba(0, 0, 0, 0.45)",
          borderWidth: "1px",
          borderColor: "blackAlpha.100",
          borderRadius: "4px",
          _dark: {
            bg: "#0E1628",
            borderColor: "rgba(59, 130, 246, 0.18)",
          },
        },
      },
    },
    Switch: {
      defaultProps: {
        size: "sm",
        colorScheme: "teal",
      },
    },
    Tag: {
      defaultProps: {
        size: "sm",
        whiteSpace: "nowrap",
      },
    },
    Tooltip: {
      baseStyle: {
        userSelect: "none",
        fontSize: "xs-sm",
        bg: "#0B1220",
        color: "#DBEAFE",
        borderRadius: "4px",
        borderWidth: "1px",
        borderColor: "rgba(59, 130, 246, 0.24)",
        px: 2,
        py: 1,
      },
    },
  },
  fontSizes: {
    "xs-sm": "0.8rem",
  },
});

export default chakraExtendTheme;
