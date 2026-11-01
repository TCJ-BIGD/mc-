import { Box, Center, Image, Text } from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { CommonIconButton } from "@/components/common/common-icon-button";
import {
  OptionItemGroup,
  OptionItemGroupProps,
  OptionItemProps,
} from "@/components/common/option-item";

// 每个工具站一个图标：优先用官网自己的 favicon（不落地任何图片文件，零磁盘占用），
// 加载失败（离线 / 404 / 网络不通）时回退到带品牌色的字母占位块，保证离线也能直观辨认。
function ToolIcon({
  domain,
  brandColor,
  monogram,
}: {
  domain: string;
  brandColor: string;
  monogram: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <Center
        boxSize="28px"
        borderRadius="md"
        bg={brandColor}
        color="white"
        fontSize="xs"
        fontWeight="700"
        flex="0 0 auto"
      >
        {monogram}
      </Center>
    );
  }

  return (
    <Image
      src={`https://${domain}/favicon.ico`}
      boxSize="28px"
      borderRadius="md"
      objectFit="contain"
      alt=""
      onError={() => setFailed(true)}
    />
  );
}

const ToolboxPage = () => {
  const { t } = useTranslation();

  // 外链按钮工厂
  const externalLink = (url: string) => (
    <CommonIconButton
      label={url}
      icon="external"
      withTooltip
      tooltipPlacement="bottom-end"
      size="xs"
      onClick={() => openUrl(url)}
    />
  );

  // 单个工具站：标题 / 描述 / 网址 / 官网域名(取 favicon) / 品牌色 / 占位字母
  const tool = (
    title: ReactNode,
    description: ReactNode,
    url: string,
    domain: string,
    brandColor: string,
    monogram: string
  ): OptionItemProps => ({
    title,
    description,
    prefixElement: (
      <ToolIcon domain={domain} brandColor={brandColor} monogram={monogram} />
    ),
    children: externalLink(url),
  });

  const toolboxGroups: OptionItemGroupProps[] = [
    {
      title: t("HelpSettingsPage.minecraft.title"),
      items: [
        tool(
          t("HelpSettingsPage.minecraft.settings.mcWiki.title"),
          t("HelpSettingsPage.minecraft.settings.mcWiki.description"),
          t("HelpSettingsPage.minecraft.settings.mcWiki.url"),
          "zh.minecraft.wiki",
          "#2e8b57",
          "W"
        ),
        tool(
          t("HelpSettingsPage.minecraft.settings.mcMod.title"),
          t("HelpSettingsPage.minecraft.settings.mcMod.description"),
          "https://www.mcmod.cn/",
          "www.mcmod.cn",
          "#2d6cdf",
          "M"
        ),
        tool(
          t("HelpSettingsPage.minecraft.settings.curseforge.title"),
          t("HelpSettingsPage.minecraft.settings.curseforge.description"),
          "https://www.curseforge.com/minecraft",
          "www.curseforge.com",
          "#f1641e",
          "C"
        ),
        tool(
          t("HelpSettingsPage.minecraft.settings.modrinth.title"),
          t("HelpSettingsPage.minecraft.settings.modrinth.description"),
          "https://modrinth.com/discover/mods",
          "modrinth.com",
          "#1bd96b",
          "M"
        ),
      ],
    },
    {
      title: "官方与资讯",
      items: [
        tool(
          "Minecraft 官方网站",
          "Minecraft 全球官方网站，含新闻、购买与版本资讯。",
          "https://www.minecraft.net/zh-hans",
          "www.minecraft.net",
          "#5cb85c",
          "M"
        ),
        tool(
          "我的世界（中国版）",
          "网易代理的中国版官网，含下载与国服资讯。",
          "https://mc.163.com/",
          "mc.163.com",
          "#d8392b",
          "网"
        ),
        tool(
          "Mojang Studios",
          "Minecraft 开发商官方网站。",
          "https://www.mojang.com/",
          "www.mojang.com",
          "#1a1a1a",
          "M"
        ),
      ],
    },
    {
      title: "创作与皮肤",
      items: [
        tool(
          "Blockbench",
          "免费的方块模型与材质建模工具，常用于 Mod、皮肤与资源包制作。",
          "https://www.blockbench.net/",
          "www.blockbench.net",
          "#4a90d9",
          "B"
        ),
        tool(
          "Planet Minecraft",
          "全球最大的 MC 作品社区，分享皮肤、地图、建筑与模组。",
          "https://www.planetminecraft.com/",
          "www.planetminecraft.com",
          "#5fbb46",
          "P"
        ),
        tool(
          "NameMC",
          "查询玩家 UUID、皮肤与历史用户名。",
          "https://namemc.com/",
          "namemc.com",
          "#3b82f6",
          "N"
        ),
      ],
    },
    {
      title: "实用查询工具",
      items: [
        tool(
          "Chunk Base",
          "种子与结构查询工具，可定位村庄、要塞、生物群系等坐标。",
          "https://www.chunkbase.com/",
          "www.chunkbase.com",
          "#1abc9c",
          "C"
        ),
        tool(
          "Minecraft Wiki（英文）",
          "官方英文 Wiki，最权威的游戏机制与版本资料。",
          "https://minecraft.wiki/",
          "minecraft.wiki",
          "#2e8b57",
          "W"
        ),
        tool(
          "MCVersions",
          "下载各历史版本的客户端与服务器文件。",
          "https://mcversions.net/",
          "mcversions.net",
          "#2980b9",
          "V"
        ),
      ],
    },
  ];

  return (
    <>
      <Box mb={5}>
        <Text fontSize="xl" fontWeight="700">
          {t("HeadNavBar.navList.toolbox")}
        </Text>
        <Text fontSize="sm" className="secondary-text" mt={1}>
          精选的 Minecraft 相关网站与工具，点击右侧按钮即可在浏览器中打开。
        </Text>
      </Box>
      {toolboxGroups.map((group, index) => (
        <OptionItemGroup title={group.title} items={group.items} key={index} />
      ))}
    </>
  );
};

export default ToolboxPage;
