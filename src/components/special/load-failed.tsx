import { Button, Flex, Text } from "@chakra-ui/react";
import { LuRotateCw } from "react-icons/lu";
import FrogRunner from "@/components/special/frog-runner";
import styles from "@/styles/load-failed.module.css";

export interface LoadFailedPageProps {
  title?: string;
  subtitle?: string;
  /** 重试回调；默认整页 reload（Tauri 里会重启 webview） */
  onRetry?: () => void;
}

const LoadFailedPage: React.FC<LoadFailedPageProps> = ({
  title = "加载失败了 😢",
  subtitle = "资源或网络开小差了。先陪小青蛙跳一会儿，等网络好了点下面的按钮重试～",
  onRetry,
}) => {
  const retry = onRetry ?? (() => window.location.reload());

  return (
    <Flex className={styles.page}>
      <Text className={styles.title}>{title}</Text>
      <Text className={styles.sub}>{subtitle}</Text>
      <div className={styles.canvasWrap}>
        <FrogRunner maxWidth={640} />
      </div>
      <Button
        className={styles.retry}
        leftIcon={<LuRotateCw />}
        colorScheme="blue"
        size="md"
        onClick={retry}
      >
        重试
      </Button>
    </Flex>
  );
};

export default LoadFailedPage;
