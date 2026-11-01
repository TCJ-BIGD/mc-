import {
  Box,
  Button,
  HStack,
  Icon,
  Input,
  NumberInput,
  NumberInputField,
  Switch,
  Text,
  useToast,
} from "@chakra-ui/react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuBlocks, LuBot, LuExternalLink, LuPlug } from "react-icons/lu";
import { CommonIconButton } from "@/components/common/common-icon-button";
import { MenuSelector } from "@/components/common/menu-selector";
import {
  OptionItemGroup,
  OptionItemGroupProps,
} from "@/components/common/option-item";
import MascotSkinPicker from "@/components/mascot-skin-picker";
import { useLauncherConfig } from "@/contexts/config";

/** 32px rounded tile used as the icon of each settings group. */
const GroupIcon = ({ icon }: { icon: React.ComponentType }) => (
  <Box
    boxSize="32px"
    borderRadius="4px"
    bg="var(--sdcl-accent-soft)"
    display="flex"
    alignItems="center"
    justifyContent="center"
  >
    <Icon as={icon} boxSize="16px" color="var(--sdcl-accent-strong)" />
  </Box>
);

/**
 * A text field that keeps a local draft and only writes the config on blur or
 * Enter — otherwise every keystroke round-trips through the backend config file.
 */
const TextField = ({
  value,
  placeholder,
  isPassword,
  width = "15rem",
  onCommit,
}: {
  value: string;
  placeholder?: string;
  isPassword?: boolean;
  width?: string;
  onCommit: (value: string) => void;
}) => {
  const [draft, setDraft] = useState(value);

  useEffect(() => setDraft(value), [value]);

  return (
    <Input
      size="xs"
      w={width}
      type={isPassword ? "password" : "text"}
      value={draft}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft.trim();
        if (next !== value) onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
};

/**
 * One-click presets for the most common OpenAI-compatible providers. Selecting
 * one fills the base URL and model so the user only has to paste an API key.
 */
const PROVIDER_PRESETS: {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
}[] = [
  {
    key: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  {
    key: "qwen",
    label: "通义千问 Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
  {
    key: "glm",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
  },
  {
    key: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  { key: "custom", label: "自定义", baseUrl: "", model: "" },
];

/** where each provider's user can create an API key (shown as a quick link) */
const PROVIDER_KEY_URLS: Record<string, string> = {
  deepseek: "https://platform.deepseek.com/api_keys",
  qwen: "https://dashscope.console.aliyun.com/apiKey",
  glm: "https://open.bigmodel.cn/usercenter/apikeys",
  openai: "https://platform.openai.com/api-keys",
};

/** which preset (if any) currently matches the saved baseUrl + model */
const currentPresetKey = (baseUrl: string, model: string): string =>
  PROVIDER_PRESETS.find(
    (p) => p.baseUrl && p.baseUrl === baseUrl && p.model === model
  )?.key ?? "custom";

const MascotSettingsPage = () => {
  const { t, i18n } = useTranslation();
  const { config, update } = useLauncherConfig();
  const toast = useToast();
  const primaryColor = config.appearance.theme.primaryColor;

  // Older saved configs may not carry these blocks yet; fall back to defaults so
  // the page never breaks on missing fields.
  const mascot = config.appearance.mascot ?? {
    blockSkin: "grass",
    frogSkin: "temperate",
    tongueEnabled: true,
  };
  const agent = config.intelligence.agent ?? {
    enabled: false,
    baseUrl: "",
    apiKey: "",
    model: "",
  };
  const mcp = config.intelligence.mcpServer?.launcher ?? {
    enabled: true,
    port: 18970,
    token: "",
  };

  const [port, setPort] = useState<number>(mcp.port);

  useEffect(() => setPort(mcp.port), [mcp.port]);

  const endpoint = `http://127.0.0.1:${mcp.port}/mcp`;

  // probe the configured model once so the user can confirm their key works
  // before relying on the frog — important when the app ships to many people
  const [testing, setTesting] = useState(false);
  const testConnection = async () => {
    if (!agent.baseUrl.trim() || !agent.model.trim()) {
      toast({
        title: t("MascotSettingsPage.agent.settings.test.notConfigured"),
        status: "warning",
        duration: 2500,
        isClosable: true,
      });
      return;
    }
    setTesting(true);
    try {
      await invoke("route_frog_query", {
        prompt: "ping",
        lang: i18n.language,
      });
      toast({
        title: t("MascotSettingsPage.agent.settings.test.success"),
        status: "success",
        duration: 2500,
        isClosable: true,
      });
    } catch (e) {
      const msg = typeof e === "string" ? e : String(e ?? "");
      toast({
        title: `${t("MascotSettingsPage.agent.settings.test.title")}：${msg}`,
        status: "error",
        duration: 4500,
        isClosable: true,
      });
    } finally {
      setTesting(false);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () =>
        toast({
          title: t("General.copy.toast.success"),
          status: "success",
          duration: 1500,
          isClosable: true,
        }),
      () =>
        toast({
          title: t("General.copy.toast.error"),
          status: "error",
          duration: 1500,
          isClosable: true,
        })
    );
  };

  const settingsGroups: OptionItemGroupProps[] = [
    {
      items: [
        {
          prefixElement: <GroupIcon icon={LuBlocks} />,
          title: t("MascotSettingsPage.title"),
          description: t("MascotSettingsPage.description"),
          children: <></>,
        },
      ],
    },

    // --- appearance ---------------------------------------------------------
    {
      title: t("MascotSettingsPage.appearance.title"),
      items: [
        {
          title: t("MascotSettingsPage.appearance.blockSkin.title"),
          description: t("MascotSettingsPage.appearance.blockSkin.description"),
          children: (
            <MascotSkinPicker
              kind="block"
              value={mascot.blockSkin}
              onChange={(id) => update("appearance.mascot.blockSkin", id)}
              labelPrefix="MascotSettingsPage.appearance.blockSkin.options"
            />
          ),
        },
        {
          title: t("MascotSettingsPage.appearance.frogSkin.title"),
          description: t("MascotSettingsPage.appearance.frogSkin.description"),
          children: (
            <MascotSkinPicker
              kind="frog"
              value={mascot.frogSkin}
              onChange={(id) => update("appearance.mascot.frogSkin", id)}
              labelPrefix="MascotSettingsPage.appearance.frogSkin.options"
            />
          ),
        },
        {
          title: t("MascotSettingsPage.appearance.tongue.title"),
          description: t("MascotSettingsPage.appearance.tongue.description"),
          children: (
            <Switch
              data-frog-target="tongue-effect"
              colorScheme={primaryColor}
              isChecked={mascot.tongueEnabled ?? true}
              onChange={(e) =>
                update("appearance.mascot.tongueEnabled", e.target.checked)
              }
            />
          ),
        },
      ],
    },

    // --- the frog's remote brain -------------------------------------------
    {
      title: t("MascotSettingsPage.agent.title"),
      headExtra: (
        <Box display="flex" alignItems="center">
          <Text fontSize="xs" className="secondary-text">
            {t("MascotSettingsPage.agent.headExtra")}
          </Text>
        </Box>
      ),
      items: [
        {
          prefixElement: <GroupIcon icon={LuBot} />,
          title: t("MascotSettingsPage.agent.settings.enabled.title"),
          description: t(
            "MascotSettingsPage.agent.settings.enabled.description"
          ),
          children: (
            <Switch
              colorScheme={primaryColor}
              isChecked={agent.enabled}
              onChange={(e) =>
                update("intelligence.agent.enabled", e.target.checked)
              }
            />
          ),
        },
        ...(agent.enabled
          ? [
              {
                title: t("MascotSettingsPage.agent.settings.preset.title"),
                description: t(
                  "MascotSettingsPage.agent.settings.preset.description"
                ),
                children: (
                  <HStack spacing={2}>
                    <MenuSelector
                      options={PROVIDER_PRESETS.map((p) => ({
                        value: p.key,
                        label: p.label,
                      }))}
                      value={currentPresetKey(agent.baseUrl, agent.model)}
                      placeholder="自定义"
                      onSelect={(key) => {
                        const p = PROVIDER_PRESETS.find((x) => x.key === key);
                        if (p && p.baseUrl) {
                          update("intelligence.agent.baseUrl", p.baseUrl);
                          update("intelligence.agent.model", p.model);
                        }
                      }}
                    />
                    {PROVIDER_KEY_URLS[
                      currentPresetKey(agent.baseUrl, agent.model)
                    ] && (
                      <Button
                        size="xs"
                        variant="link"
                        colorScheme={primaryColor}
                        rightIcon={<Icon as={LuExternalLink} />}
                        onClick={() =>
                          openUrl(
                            PROVIDER_KEY_URLS[
                              currentPresetKey(agent.baseUrl, agent.model)
                            ]
                          )
                        }
                      >
                        {t("MascotSettingsPage.agent.settings.getApiKey.title")}
                      </Button>
                    )}
                  </HStack>
                ),
              },
              {
                title: t("MascotSettingsPage.agent.settings.baseUrl.title"),
                description: t(
                  "MascotSettingsPage.agent.settings.baseUrl.description"
                ),
                children: (
                  <TextField
                    value={agent.baseUrl}
                    placeholder={
                      t(
                        "MascotSettingsPage.agent.settings.baseUrl.placeholder"
                      ) as string
                    }
                    onCommit={(v) => update("intelligence.agent.baseUrl", v)}
                  />
                ),
              },
              {
                title: t("MascotSettingsPage.agent.settings.model.title"),
                description: t(
                  "MascotSettingsPage.agent.settings.model.description"
                ),
                children: (
                  <TextField
                    value={agent.model}
                    placeholder={
                      t(
                        "MascotSettingsPage.agent.settings.model.placeholder"
                      ) as string
                    }
                    onCommit={(v) => update("intelligence.agent.model", v)}
                  />
                ),
              },
              {
                title: t("MascotSettingsPage.agent.settings.apiKey.title"),
                description: t(
                  "MascotSettingsPage.agent.settings.apiKey.description"
                ),
                children: (
                  <TextField
                    value={agent.apiKey}
                    isPassword
                    placeholder={
                      t(
                        "MascotSettingsPage.agent.settings.apiKey.placeholder"
                      ) as string
                    }
                    onCommit={(v) => update("intelligence.agent.apiKey", v)}
                  />
                ),
              },
              {
                title: t("MascotSettingsPage.agent.settings.test.title"),
                description: t(
                  "MascotSettingsPage.agent.settings.test.description"
                ),
                children: (
                  <Button
                    size="xs"
                    colorScheme={primaryColor}
                    isLoading={testing}
                    onClick={testConnection}
                  >
                    {t("MascotSettingsPage.agent.settings.test.title")}
                  </Button>
                ),
              },
            ]
          : []),
      ],
    },

    // --- MCP server for external agents ------------------------------------
    {
      title: t("MascotSettingsPage.mcpServer.title"),
      headExtra: (
        <Box display="flex" alignItems="center">
          <Text fontSize="xs" className="secondary-text">
            {t("MascotSettingsPage.mcpServer.headExtra")}
          </Text>
        </Box>
      ),
      items: [
        {
          prefixElement: <GroupIcon icon={LuPlug} />,
          title: t("MascotSettingsPage.mcpServer.settings.enabled.title"),
          description: t(
            "MascotSettingsPage.mcpServer.settings.enabled.description"
          ),
          children: (
            <Switch
              colorScheme={primaryColor}
              isChecked={mcp.enabled}
              onChange={(e) =>
                update(
                  "intelligence.mcpServer.launcher.enabled",
                  e.target.checked
                )
              }
            />
          ),
        },
        ...(mcp.enabled
          ? [
              {
                title: t(
                  "MascotSettingsPage.mcpServer.settings.endpoint.title"
                ),
                description: t(
                  "MascotSettingsPage.mcpServer.settings.endpoint.description"
                ),
                children: (
                  <HStack spacing={1}>
                    <Text
                      fontSize="xs"
                      className="secondary-text"
                      noOfLines={1}
                    >
                      {endpoint}
                    </Text>
                    <CommonIconButton
                      icon="copy"
                      withTooltip
                      tooltipPlacement="bottom-end"
                      size="xs"
                      onClick={() => copy(endpoint)}
                    />
                  </HStack>
                ),
              },
              {
                title: t("MascotSettingsPage.mcpServer.settings.port.title"),
                description: t(
                  "MascotSettingsPage.mcpServer.settings.port.description"
                ),
                children: (
                  <NumberInput
                    min={1}
                    max={65535}
                    size="xs"
                    maxW={16}
                    value={port}
                    onChange={(value) => {
                      if (!/^\d*$/.test(value)) return;
                      setPort(Number(value));
                    }}
                    onBlur={() => {
                      const nextPort = Math.max(
                        1,
                        Math.min(port || 18970, 65535)
                      );
                      setPort(nextPort);
                      update("intelligence.mcpServer.launcher.port", nextPort);
                    }}
                  >
                    <NumberInputField pr={0} />
                  </NumberInput>
                ),
              },
              {
                title: t("MascotSettingsPage.mcpServer.settings.token.title"),
                description: t(
                  "MascotSettingsPage.mcpServer.settings.token.description"
                ),
                children: (
                  <HStack spacing={1}>
                    <Text
                      fontSize="xs"
                      className="secondary-text"
                      fontFamily="mono"
                    >
                      {mcp.token ? `${mcp.token.slice(0, 8)}…` : "—"}
                    </Text>
                    <CommonIconButton
                      icon="copy"
                      withTooltip
                      tooltipPlacement="bottom-end"
                      size="xs"
                      isDisabled={!mcp.token}
                      onClick={() => copy(mcp.token)}
                    />
                  </HStack>
                ),
              },
              {
                title: t("MascotSettingsPage.mcpServer.settings.docs.title"),
                description: t(
                  "MascotSettingsPage.mcpServer.settings.docs.description"
                ),
                children: (
                  <CommonIconButton
                    label={t("MascotSettingsPage.mcpServer.settings.docs.url")}
                    icon="external"
                    withTooltip
                    tooltipPlacement="bottom-end"
                    size="xs"
                    onClick={() => {
                      openUrl(
                        t("MascotSettingsPage.mcpServer.settings.docs.url")
                      );
                    }}
                  />
                ),
              },
            ]
          : []),
      ],
    },
  ];

  return (
    <>
      {settingsGroups.map((group, index) => (
        <OptionItemGroup key={index} {...group} />
      ))}
    </>
  );
};

export default MascotSettingsPage;
