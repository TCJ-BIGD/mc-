import { BoxProps, Card } from "@chakra-ui/react";
import React, { forwardRef } from "react";
import cardStyles from "@/styles/card.module.css";

interface AdvancedCardProps extends Omit<BoxProps, "children"> {
  variant?: string;
  level?: "back" | "front";
  children?: React.ReactNode;
}

const AdvancedCard = forwardRef<HTMLDivElement, AdvancedCardProps>(
  ({ variant = "elevated", level = "back", children, ...props }, ref) => {
    return (
      <Card
        ref={ref}
        variant={variant}
        {...props}
        className={`${cardStyles[`card-${level}`]} ${props.className || ""}`}
      >
        {children}
      </Card>
    );
  }
);

AdvancedCard.displayName = "AdvancedCard";

export default AdvancedCard;
