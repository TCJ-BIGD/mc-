import { Stack, StackProps, Tooltip } from "@chakra-ui/react";
import React from "react";
import SelectableButton from "@/components/common/selectable-button";

export interface MenuItem {
  label: React.ReactNode;
  value: any;
  tooltip?: string;
  /** optional `data-frog-target` id so the mascot's tongue can aim at it */
  dataFrogTarget?: string;
}

export interface NavMenuProps extends StackProps {
  items: MenuItem[];
  selectedKeys?: any[];
  onClick?: (value: any) => void;
  size?: string;
  /** vertical = side list (default); horizontal = top bar inside a page board */
  orientation?: "vertical" | "horizontal";
  /**
   * Pass "tab" when the menu switches between panels of the same page instead
   * of navigating: the stack becomes a `tablist` and every entry a `tab` with
   * `aria-selected`, so screen readers announce it as tabs (WCAG 4.1.2).
   */
  itemRole?: "tab";
}

const NavMenu: React.FC<NavMenuProps> = ({
  items,
  selectedKeys = [],
  onClick,
  size = "sm",
  orientation = "vertical",
  itemRole,
  ...props
}) => {
  const isHorizontal = orientation === "horizontal";

  return (
    <Stack
      align={isHorizontal ? "center" : "stretch"}
      spacing={isHorizontal ? 1 : 0.5}
      direction={isHorizontal ? "row" : "column"}
      role={itemRole === "tab" ? "tablist" : undefined}
      {...(isHorizontal && {
        overflowX: "auto",
        overflowY: "hidden",
        minW: 0,
      })}
      {...props}
    >
      {items.map((item) => (
        <Tooltip
          label={item.tooltip}
          placement={isHorizontal ? "bottom" : "right"}
          key={item.value}
        >
          <Stack
            align="stretch"
            direction="column"
            flexShrink={0}
            flex={isHorizontal ? "0 0 auto" : undefined}
          >
            <SelectableButton
              key={item.value}
              size={size}
              role={itemRole}
              aria-selected={
                itemRole === "tab"
                  ? selectedKeys.includes(item.value)
                  : undefined
              }
              isSelected={selectedKeys.includes(item.value)}
              data-frog-target={item.dataFrogTarget}
              onClick={() => onClick && onClick(item.value)}
            >
              {item.label}
            </SelectableButton>
          </Stack>
        </Tooltip>
      ))}
    </Stack>
  );
};

export default NavMenu;
