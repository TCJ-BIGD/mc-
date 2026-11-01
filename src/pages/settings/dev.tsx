import { Button, Text, VStack } from "@chakra-ui/react";
import { invoke } from "@tauri-apps/api/core";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  OptionItemGroup,
  OptionItemGroupProps,
} from "@/components/common/option-item";
import SkinPreview from "@/components/skin-preview";
import { DownloadTaskParam, TaskParam, TaskTypeEnums } from "@/models/task";
import { TaskService } from "@/services/task";
import { isProd } from "@/utils/env";
import { createWindow } from "@/utils/window";

const DevSettingsPage = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const [taskId, setTaskId] = useState<number | null>(null);

  useEffect(() => {
    if (isProd) {
      router.push("/settings");
    }
  }, [router]);

  const devSettingGroups: OptionItemGroupProps[] = [
    {
      title: t("DevToolbar.tooltip"),
      items: [
        {
          title: "创建测试窗口",
          description: "打开一个独立的 game-error 测试窗口",
          children: (
            <Button
              variant="subtle"
              size="xs"
              onClick={() =>
                createWindow(
                  `game_error_dev_${Date.now()}`,
                  "/standalone/game-error",
                  {
                    title: "Game Error",
                    minWidth: 640,
                    minHeight: 440,
                  }
                )
              }
            >
              创建
            </Button>
          ),
        },
        {
          title: "启动游戏（测试）",
          description: "调用 launch_game invoke，instanceId = 4",
          children: (
            <Button
              variant="subtle"
              size="xs"
              onClick={async () => {
                try {
                  await invoke("launch_game", { instanceId: 4 });
                } catch (error) {
                  logger.error("Error invoking launch_game:", error);
                }
              }}
            >
              启动
            </Button>
          ),
        },
        {
          title: "下载任务测试",
          description: "调度一个测试下载任务",
          children: (
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                logger.info("Download button clicked");
                const dl: DownloadTaskParam[] = [
                  {
                    src: "https://edge.forgecdn.net/files/3045/381/%5B___MixinCompat-0.8___%5D.jar",
                    dest: "D:\\mods\\[___MixinCompat-0.8___].jar",
                    taskType: TaskTypeEnums.Download,
                  },
                ];
                TaskService.scheduleProgressiveTaskGroup(
                  "group1",
                  dl as TaskParam[]
                );
              }}
            >
              开始
            </Button>
          ),
        },
        {
          title: "瞬态任务测试",
          description: "占位按钮，用于快速验证任务列表",
          children: (
            <Button variant="subtle" size="xs">
              瞬态任务
            </Button>
          ),
        },
      ],
    },
    {
      title: "组件预览",
      items: [
        {
          title: "皮肤预览",
          description: "渲染 SkinPreview 组件",
          children: <SkinPreview />,
        },
      ],
    },
  ];

  if (isProd) {
    return (
      <VStack align="start" spacing={4}>
        <Text className="secondary-text">开发工具在生产模式下不可用。</Text>
      </VStack>
    );
  }

  return (
    <>
      {devSettingGroups.map((group, index) => (
        <OptionItemGroup title={group.title} items={group.items} key={index} />
      ))}
    </>
  );
};

export default DevSettingsPage;
