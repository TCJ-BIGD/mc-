import {
  Card,
  HStack,
  Image,
  Slider,
  SliderFilledTrack,
  SliderThumb,
  SliderTrack,
  Switch,
  Text,
  VStack,
} from "@chakra-ui/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChakraColorSelectPopover } from "@/components/chakra-color-selector";
import { MenuSelector } from "@/components/common/menu-selector";
import {
  OptionItemGroup,
  OptionItemGroupProps,
} from "@/components/common/option-item";
import SegmentedControl from "@/components/common/segmented";
import { BG_IMAGE_SRC, useLauncherConfig } from "@/contexts/config";

const AppearanceSettingsPage = () => {
  const { t } = useTranslation();
  const { config, update } = useLauncherConfig();
  const appearanceConfigs = config.appearance;
  const primaryColor = appearanceConfigs.theme.primaryColor;
  const [fonts, setFonts] = useState<string[]>([]);

  const HeadNavStyleMenu = () => {
    const headNavStyleTypes = ["standard", "simplified", "adaptive"];

    return (
      <MenuSelector
        options={headNavStyleTypes.map((type) => ({
          value: type,
          label: t(
            `AppearanceSettingsPage.theme.settings.headNavStyle.type.${type}`
          ),
        }))}
        value={appearanceConfigs.theme.headNavStyle}
        onSelect={(value) =>
          update("appearance.theme.headNavStyle", value as string)
        }
        placeholder={t(
          `AppearanceSettingsPage.theme.settings.headNavStyle.type.${appearanceConfigs.theme.headNavStyle}`
        )}
      />
    );
  };

  const buildFontName = (font: string) => {
    return font === "%built-in"
      ? t("AppearanceSettingsPage.font.settings.fontFamily.default")
      : font;
  };

  const FontFamilyMenu = ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => {
    return (
      <MenuSelector
        options={fonts.map((font) => ({
          value: font,
          label: (
            <Text
              fontFamily={font === "%built-in" ? "-apple-system, Sinter" : font}
              fontSize="xs"
            >
              {buildFontName(font)}
            </Text>
          ),
        }))}
        value={value}
        onSelect={(v) => onChange(v as string)}
        placeholder={buildFontName(value)}
        isLazy
        menuListProps={{ maxH: "40vh", overflowY: "auto" }}
      />
    );
  };

  const FontSizeSlider = () => {
    return (
      <HStack spacing={2}>
        <Text fontSize="10.88px">
          {" "}
          {/* 85% */}
          {t("AppearanceSettingsPage.font.settings.fontSize.small")}
        </Text>
        <Slider
          value={appearanceConfigs.font.fontSize}
          min={85}
          max={115}
          step={5}
          w={32}
          colorScheme={primaryColor}
          onChange={(value) => {
            update("appearance.font.fontSize", value);
          }}
        >
          <SliderTrack>
            <SliderFilledTrack />
          </SliderTrack>
          <SliderThumb />
        </Slider>
        <Text fontSize="14.72px">
          {" "}
          {/* 115% */}
          {t("AppearanceSettingsPage.font.settings.fontSize.large")}
        </Text>
      </HStack>
    );
  };

  // Static preview of the (single, fixed) launcher wallpaper.
  const BackgroundCard = ({ label }: { label: string }) => (
    <VStack spacing={1}>
      <Card
        w="6rem"
        h="3.375rem"
        boxShadow={`0 0 0 1.5px var(--chakra-colors-${primaryColor}-500)`}
        overflow="hidden"
      >
        <Image
          w="100%"
          h="100%"
          src={BG_IMAGE_SRC}
          alt="hero-background"
          objectFit="cover"
          position="absolute"
          borderRadius="sm"
        />
      </Card>
      <Text maxW="6rem" fontSize="xs" mt="-1px" isTruncated>
        {label}
      </Text>
    </VStack>
  );

  // The wallpaper is fixed to the launch-page artwork: one non-
  // interactive preview, no presets, no custom uploads.
  const FixedBackground = () => (
    <BackgroundCard
      label={t("AppearanceSettingsPage.background.settings.fixed.name")}
    />
  );

  const appearanceSettingGroups: OptionItemGroupProps[] = [
    {
      title: t("AppearanceSettingsPage.theme.title"),
      items: [
        {
          title: t("AppearanceSettingsPage.theme.settings.primaryColor.title"),
          children: (
            <ChakraColorSelectPopover
              current={primaryColor}
              onColorSelect={(color) => {
                update("appearance.theme.primaryColor", color);
              }}
            />
          ),
        },
        {
          title: t("AppearanceSettingsPage.theme.settings.colorMode.title"),
          children: (
            <SegmentedControl
              selected={appearanceConfigs.theme.colorMode}
              onSelectItem={(s) => {
                update("appearance.theme.colorMode", s as string);
              }}
              size="xs"
              itemTarget={(v) => v}
              items={["system", "light", "dark"].map((item) => ({
                label: t(
                  `AppearanceSettingsPage.theme.settings.colorMode.type.${item}`
                ),
                value: item,
              }))}
            />
          ),
        },
        {
          title: t("AppearanceSettingsPage.theme.settings.headNavStyle.title"),
          children: <HeadNavStyleMenu />,
        },
      ],
    },

    {
      title: t("AppearanceSettingsPage.font.title"),
      items: [
        {
          title: t("AppearanceSettingsPage.font.settings.fontFamily.title"),
          children: (
            <FontFamilyMenu
              value={appearanceConfigs.font.fontFamily}
              onChange={(v) => update("appearance.font.fontFamily", v)}
            />
          ),
        },
        {
          title: t("AppearanceSettingsPage.font.settings.logFontFamily.title"),
          description: (
            <Text
              fontFamily={
                appearanceConfigs.font.logFontFamily !== "%built-in"
                  ? appearanceConfigs.font.logFontFamily
                  : "'Courier New', monospace"
              }
              fontSize="xs"
              className="secondary-text"
            >
              [11:45:14] [Render thread/INFO]: Preparing spawn area: 23%
            </Text>
          ),
          children: (
            <FontFamilyMenu
              value={appearanceConfigs.font.logFontFamily}
              onChange={(v) => update("appearance.font.logFontFamily", v)}
            />
          ),
        },
        // font size settings cannot work in Windows now: https://github.com/UNIkeEN/SJMCL/issues/376
        ...(config.basicInfo.osType !== "windows"
          ? [
              {
                title: t("AppearanceSettingsPage.font.settings.fontSize.title"),
                children: <FontSizeSlider />,
              },
            ]
          : []),
      ],
    },
    {
      title: t("AppearanceSettingsPage.background.title"),
      items: [
        {
          title: t("AppearanceSettingsPage.background.settings.fixed.title"),
          description: t(
            "AppearanceSettingsPage.background.settings.fixed.description"
          ),
          children: <FixedBackground />,
        },
      ],
    },
    {
      title: t("AppearanceSettingsPage.accessibility.title"),
      items: [
        {
          title: t(
            "AppearanceSettingsPage.accessibility.settings.invertColors.title"
          ),
          children: (
            <Switch
              colorScheme={primaryColor}
              data-frog-target="invertColors"
              isChecked={appearanceConfigs.accessibility.invertColors}
              onChange={(e) => {
                update(
                  "appearance.accessibility.invertColors",
                  e.target.checked
                );
              }}
            />
          ),
        },
        {
          title: t(
            "AppearanceSettingsPage.accessibility.settings.enhanceContrast.title"
          ),
          children: (
            <Switch
              colorScheme={primaryColor}
              data-frog-target="enhanceContrast"
              isChecked={appearanceConfigs.accessibility.enhanceContrast}
              onChange={(e) => {
                update(
                  "appearance.accessibility.enhanceContrast",
                  e.target.checked
                );
              }}
            />
          ),
        },
      ],
    },
  ];

  return (
    <>
      {appearanceSettingGroups.map((group, index) => (
        <OptionItemGroup title={group.title} items={group.items} key={index} />
      ))}
    </>
  );
};

export default AppearanceSettingsPage;
