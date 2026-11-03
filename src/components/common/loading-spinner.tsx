import styles from "@/styles/loading-spinner.module.css";

interface LoadingSpinnerProps {
  /** 直径（px），默认 16 */
  size?: number;
  /** 颜色，默认跟随品牌主色；可传 CSS 颜色或 var() */
  color?: string;
  className?: string;
  /**
   * 撑满父容器并垂直+水平居中。用于「整块区域正在加载」的占位，
   * 替代原先包一层 <Center> 却只贴顶部的写法。
   */
  centered?: boolean;
}

// 尖顶六边形，与 SDCL 标志同形（外径 10，viewBox 0 0 24 24）
const HEX_PATH = "M12 2 L20.66 7 L20.66 17 L12 22 L3.34 17 L3.34 7 Z";
const HEX_PERIMETER = 60;

const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 16,
  color = "var(--sdcl-accent)",
  className,
  centered = false,
}) => {
  const svg = (
    <svg
      className={`${styles.hex}${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="status"
      aria-label="loading"
      style={{ color }}
    >
      {/* 静态淡色六边形，保留标志轮廓 */}
      <path
        d={HEX_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity={0.22}
      />
      {/* 旋转的亮色短弧，绕六边形行进表示加载 */}
      <path
        className={styles.spin}
        d={HEX_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={`14 ${HEX_PERIMETER - 14}`}
      />
    </svg>
  );

  if (!centered) return svg;

  return <div className={styles.centered}>{svg}</div>;
};

export default LoadingSpinner;
