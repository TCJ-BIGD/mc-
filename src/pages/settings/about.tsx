import {
  Button,
  Flex,
  HStack,
  Tag,
  TagLabel,
  Text,
  Tooltip,
  Wrap,
  useToast as useChakraToast,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuGithub } from "react-icons/lu";
import { CommonIconButton } from "@/components/common/common-icon-button";
import {
  OptionItemGroup,
  OptionItemGroupProps,
} from "@/components/common/option-item";
import { TitleFullWithLogo } from "@/components/logo-title";
import { useLauncherConfig } from "@/contexts/config";
import { useSharedModals } from "@/contexts/shared-modal";
import { useToast } from "@/contexts/toast";
import { Contributor, SDCL_CONTRIBUTORS } from "@/data/contributors";
import { BuildType } from "@/enums/misc";
import { displayLauncherVersion, isValidSemanticVersion } from "@/utils/string";

/** 贡献者标签流：有 GitHub 身份的可点击跳转主页，无则灰标 */
const ContributorTags = ({
  contributors,
  colorScheme,
}: {
  contributors: Contributor[];
  colorScheme: string;
}) => (
  <Wrap spacing={2} spacingY={2} py={0.5}>
    {contributors.map((c) => {
      const tag = (
        <Tag
          size="sm"
          borderRadius="full"
          variant="subtle"
          colorScheme={c.github ? colorScheme : "gray"}
          cursor={c.github ? "pointer" : "default"}
          onClick={
            c.github
              ? () => openUrl(`https://github.com/${c.github}`)
              : undefined
          }
        >
          <TagLabel>{c.label}</TagLabel>
        </Tag>
      );
      return c.github ? (
        <Tooltip key={c.label} label={`github.com/${c.github}`} hasArrow>
          {tag}
        </Tooltip>
      ) : (
        <span key={c.label}>{tag}</span>
      );
    })}
  </Wrap>
);

const AboutSettingsPage = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const { close: closeToast } = useChakraToast();
  const { openSharedModal } = useSharedModals();

  const { config, newerVersion, handleCheckLauncherUpdate } =
    useLauncherConfig();
  const basicInfo = config.basicInfo;
  const primaryColor = config.appearance.theme.primaryColor;

  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const ackList = {
    skinview3d: "https://github.com/bs-community/skinview3d",
    mcim: "https://www.mcimirror.top",
    bmclapi: "https://bmclapidoc.bangbang93.com/",
    hmcl: "https://hmcl.huangyuhui.net/",
    littleskin: "https://github.com/LittleSkinChina",
    sinter: "https://www.ui.cn/detail/615564",
  };

  const checkUpdate = useCallback(async () => {
    setCheckingUpdate(true);
    let checkingToast = toast({
      title: t("AboutSettingsPage.about.settings.version.checkToast.loading"),
      status: "loading",
    });
    const res = await handleCheckLauncherUpdate();
    closeToast(checkingToast);
    if (res.version === "up2date") {
      toast({
        title: t("AboutSettingsPage.about.settings.version.checkToast.up2date"),
        status: "success",
      });
    } else if (res.version === "") {
      toast({
        title: t("AboutSettingsPage.about.settings.version.checkToast.error"),
        status: "error",
      });
    } else openSharedModal("notify-new-version", { newVersion: res });
    setCheckingUpdate(false);
  }, [handleCheckLauncherUpdate, t, toast, closeToast, openSharedModal]);

  const aboutSettingGroups: OptionItemGroupProps[] = [
    {
      title: t("AboutSettingsPage.workDeclaration.title"),
      items: [
        {
          title: t("AboutSettingsPage.workDeclaration.modifiedCopyright.title"),
          description: t(
            "AboutSettingsPage.workDeclaration.modifiedCopyright.description"
          ),
          children: <></>,
        },
        {
          title: t("AboutSettingsPage.workDeclaration.changelog.title"),
          description: t(
            "AboutSettingsPage.workDeclaration.changelog.description"
          ),
          children: <></>,
        },
      ],
    },
    {
      title: t("AboutSettingsPage.about.title"),
      items: [
        <TitleFullWithLogo key={0} />,
        {
          title: t("AboutSettingsPage.about.settings.version.title"),
          children: (
            <HStack>
              <Text fontSize="xs-sm" className="secondary-text">
                {displayLauncherVersion(basicInfo)}
              </Text>
              {basicInfo.buildType === BuildType.Release &&
                isValidSemanticVersion(basicInfo.launcherVersion) && (
                  <Button
                    variant="subtle"
                    colorScheme={newerVersion.version ? primaryColor : "gray"}
                    size="xs"
                    onClick={
                      newerVersion.version
                        ? () => {
                            openSharedModal("notify-new-version", {
                              newVersion: newerVersion,
                            });
                          }
                        : checkUpdate
                    }
                    isLoading={checkingUpdate}
                  >
                    {newerVersion.version
                      ? t("AboutSettingsPage.about.settings.version.foundNew")
                      : t(
                          "AboutSettingsPage.about.settings.version.checkUpdate"
                        )}
                  </Button>
                )}
            </HStack>
          ),
        },
        {
          title: t("AboutSettingsPage.about.settings.sourceCode.title"),
          children: (
            <CommonIconButton
              label="https://github.com/TCJ-BIGD/mc-"
              icon="external"
              withTooltip
              tooltipPlacement="bottom-end"
              size="xs"
              h={18}
              onClick={() => {
                openUrl("https://github.com/TCJ-BIGD/mc-");
              }}
            />
          ),
        },
      ],
    },
    {
      title: t("AboutSettingsPage.ack.title"),
      items: Object.entries(ackList).map(([key, url]) => {
        return {
          title: t(`AboutSettingsPage.ack.settings.${key}.title`),
          description: t(`AboutSettingsPage.ack.settings.${key}.description`),
          children: (
            <CommonIconButton
              label={url}
              icon="external"
              withTooltip
              tooltipPlacement="bottom-end"
              size="xs"
              onClick={() => {
                openUrl(url);
              }}
            />
          ),
        };
      }),
    },
    {
      // 两级抽屉：一级「开发者名单」→ 二级按来源分组的贡献者
      title: t("AboutSettingsPage.about.settings.contributors.title"),
      isAccordion: true,
      initialIsOpen: false,
      items: [
        <OptionItemGroup
          key="sdcl"
          title={t("AboutSettingsPage.about.settings.contributors.sdcl")}
          isAccordion
          pl={3}
          withInCard={false}
          withDivider={false}
          items={[
            <ContributorTags
              key="sdcl-tags"
              contributors={SDCL_CONTRIBUTORS}
              colorScheme={primaryColor}
            />,
          ]}
        />,
        // 上游 SJMCL 作者（SJMCL_CONTRIBUTORS）当前不在界面展示：GPLv3 与
        // LICENSE.EXTRA 只要求「关于 → 法律信息」保留基于 SJMCL 的声明与原仓库
        // 链接，不要求逐人署名。若要恢复该分组，解注释下面一项并从
        // "@/data/contributors" 一并导入 SJMCL_CONTRIBUTORS。
        // <OptionItemGroup
        //   key="sjmcl"
        //   title={t("AboutSettingsPage.about.settings.contributors.sjmcl")}
        //   isAccordion
        //   withInCard={false}
        //   withDivider={false}
        //   items={[
        //     <ContributorTags
        //       key="sjmcl-tags"
        //       contributors={SJMCL_CONTRIBUTORS}
        //       colorScheme={primaryColor}
        //     />,
        //   ]}
        // />,
      ],
    },
    {
      title: t("AboutSettingsPage.legalInfo.title"),
      items: [
        {
          title: "基于 SJMCL 二次开发 / Based on SJMCL",
          description: "https://github.com/UNIkeEN/SJMCL",
          children: (
            <CommonIconButton
              label="https://github.com/UNIkeEN/SJMCL"
              icon="external"
              withTooltip
              tooltipPlacement="bottom-end"
              size="xs"
              h={18}
              onClick={() => {
                openUrl("https://github.com/UNIkeEN/SJMCL");
              }}
            />
          ),
        },
        {
          title: t("AboutSettingsPage.legalInfo.settings.copyright.title"),
          description: t(
            "AboutSettingsPage.legalInfo.settings.copyright.description"
          ),
          children: <></>,
        },
        {
          title: t(
            "AboutSettingsPage.legalInfo.settings.openSourceLicense.title"
          ),
          description: t(
            "AboutSettingsPage.legalInfo.settings.openSourceLicense.description"
          ),
          children: (
            <CommonIconButton
              label="https://github.com/UNIkeEN/SJMCL?tab=readme-ov-file#copyright"
              icon="external"
              withTooltip
              tooltipPlacement="bottom-end"
              size="xs"
              onClick={() => {
                openUrl(
                  "https://github.com/UNIkeEN/SJMCL?tab=readme-ov-file#copyright"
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
      {aboutSettingGroups.map((group, index) => (
        <OptionItemGroup {...group} key={index} />
      ))}
      <Flex justify="center" mt={3} mb={1}>
        <Button
          variant="subtle"
          colorScheme={primaryColor}
          size="sm"
          leftIcon={<LuGithub />}
          onClick={() => openSharedModal("star-us")}
        >
          {t("AboutSettingsPage.about.followUs")}
        </Button>
      </Flex>
    </>
  );
};

export default AboutSettingsPage;
