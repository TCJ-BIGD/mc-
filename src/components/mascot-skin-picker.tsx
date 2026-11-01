import { Box, Card, Text, VStack, Wrap, WrapItem } from "@chakra-ui/react";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { mascotThumb } from "@/components/special/frog3d/thumb";
import {
  BLOCK_SKIN_IDS,
  FROG_SKIN_IDS,
} from "@/components/special/mascot-skins";
import { useLauncherConfig } from "@/contexts/config";

export type MascotSkinKind = "block" | "frog";

const SKIN_IDS: Record<MascotSkinKind, string[]> = {
  block: BLOCK_SKIN_IDS,
  frog: FROG_SKIN_IDS,
};

// Renders the *real* 3D model once per variant through a shared off-screen
// renderer, then shows it as an image — a dozen live WebGL canvases would
// exceed the browser's context limit.
const Thumb = ({ kind, skin }: { kind: MascotSkinKind; skin: string }) => {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    // defer a frame so the whole grid doesn't stall the first paint
    const id = window.setTimeout(() => {
      if (alive) setSrc(mascotThumb(kind, skin));
    }, 0);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [kind, skin]);

  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width="100%"
      height="100%"
      style={{ objectFit: "cover", display: "block" }}
    />
  ) : (
    <Box w="100%" h="100%" />
  );
};

const SkinCard = ({
  selected,
  onSelect,
  label,
  preview,
  target,
}: {
  selected: boolean;
  onSelect: () => void;
  label: string;
  preview: ReactNode;
  target: string;
}) => {
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  return (
    <VStack spacing={1}>
      <Card
        as="button"
        type="button"
        aria-pressed={selected}
        aria-label={label}
        data-frog-target={target}
        w="4.5rem"
        h="4.5rem"
        {...(selected && {
          boxShadow: `0 0 0 1.5px var(--chakra-colors-${primaryColor}-500)`,
        })}
        overflow="hidden"
        cursor="pointer"
        onClick={onSelect}
      >
        {preview}
      </Card>
      <Text
        maxW="4.5rem"
        fontSize="xs"
        className={!selected ? "secondary-text" : ""}
        isTruncated
      >
        {label}
      </Text>
    </VStack>
  );
};

interface MascotSkinPickerProps {
  kind: MascotSkinKind;
  value: string;
  onChange: (id: string) => void;
  /** i18n prefix whose `options.<id>` holds the label of each skin */
  labelPrefix: string;
}

/**
 * WYSIWYG picker for the launch-page mascot: one card per skin, rendered from
 * the real 3D model so the user sees exactly what they are choosing.
 */
const MascotSkinPicker = ({
  kind,
  value,
  onChange,
  labelPrefix,
}: MascotSkinPickerProps) => {
  const { t } = useTranslation();

  return (
    <Wrap spacing={3} justify="flex-end">
      {SKIN_IDS[kind].map((id) => (
        <WrapItem key={id}>
          <SkinCard
            selected={value === id}
            onSelect={() => onChange(id)}
            label={t(`${labelPrefix}.${id}`)}
            target={`${kind}-${id}`}
            preview={<Thumb kind={kind} skin={id} />}
          />
        </WrapItem>
      ))}
    </Wrap>
  );
};

export default MascotSkinPicker;
