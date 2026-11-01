import {
  Button,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  ModalProps,
  Text,
  useToken,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useLauncherConfig } from "@/contexts/config";
import styles from "@/styles/star-us-modal.module.css";

// 固定坐标的星点（x/y 为 hero 的百分比，s 为像素直径，d 为动画延迟秒）。
// 写死而不是随机生成，避免 SSR 与客户端首帧不一致导致 hydration 抖动。
const STARS = [
  { x: 11, y: 24, s: 4, d: 0 },
  { x: 20, y: 62, s: 2.5, d: 1.4 },
  { x: 29, y: 18, s: 2.5, d: 2.2 },
  { x: 36, y: 78, s: 4, d: 0.7 },
  { x: 63, y: 20, s: 2.5, d: 1.9 },
  { x: 70, y: 68, s: 4, d: 0.4 },
  { x: 79, y: 32, s: 2.5, d: 2.6 },
  { x: 88, y: 58, s: 4, d: 1.1 },
  { x: 46, y: 12, s: 2.5, d: 3 },
  { x: 55, y: 86, s: 2.5, d: 2.4 },
];

const StarUsModal: React.FC<Omit<ModalProps, "children">> = ({ ...props }) => {
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  // 从 Chakra 调色板取两档：浅色模式用 500，深色模式用 300，避免深底上发闷
  const [accent500, accent300] = useToken("colors", [
    `${primaryColor}.500`,
    `${primaryColor}.300`,
  ]);

  const heroVars = {
    "--star-accent-light": accent500,
    "--star-accent-dark": accent300,
  } as CSSProperties;

  const handleStar = () => {
    openUrl("https://github.com/TCJ-BIGD/mc-");
    props.onClose();
  };

  return (
    <Modal
      autoFocus={false}
      size={{ base: "sm", lg: "md" }}
      returnFocusOnClose={false}
      {...props}
    >
      <ModalOverlay />
      <ModalContent className={styles.content}>
        <div className={styles.hero} style={heroVars} aria-hidden>
          {STARS.map((star, index) => (
            <span
              key={index}
              className={styles.star}
              style={
                {
                  "--x": star.x,
                  "--y": star.y,
                  "--s": star.s,
                  "--d": star.d,
                } as CSSProperties
              }
            />
          ))}
          <svg className={styles.badge} viewBox="0 0 48 48">
            {/* 外圈虚线环缓慢旋转，内圈静止，形成“星轨”层次 */}
            <circle className={styles.ringInner} cx="24" cy="24" r="17" />
            <circle className={styles.ring} cx="24" cy="24" r="21" />
            <path
              className={styles.spark}
              d="M24 9 L27.2 20.8 L39 24 L27.2 27.2 L24 39 L20.8 27.2 L9 24 L20.8 20.8 Z"
            />
          </svg>
        </div>
        <ModalCloseButton className={styles.close} />
        <ModalHeader className={styles.title} pt={5} pb={2} pr={12}>
          {t("StarUsModal.header.title")}
        </ModalHeader>
        <ModalBody pt={0} pb={4}>
          <Text className={styles.body}>{t("StarUsModal.body")}</Text>
        </ModalBody>
        <ModalFooter gap={2} pt={0} pb={5}>
          <Button
            variant="ghost"
            className={styles.later}
            onClick={props.onClose}
          >
            {t("StarUsModal.button.later")}
          </Button>
          <Button colorScheme={primaryColor} onClick={handleStar}>
            {t("StarUsModal.button.starUs")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};

export default StarUsModal;
