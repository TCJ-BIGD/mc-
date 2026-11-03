import { Spinner } from "@chakra-ui/react";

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

/** 把历史调用点里 "grey" 归一成 Chakra 的 "gray" token */
const normalizeColor = (color: string): string =>
  color === "grey" ? "gray" : color;

/**
 * 圆形加载指示器，与项目其它地方使用的 Chakra 原生 <Spinner> 一致。
 * 保留 size（像素直径）/ color / centered 接口，原调用点无需改动。
 */
const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = 16,
  color = "var(--sdcl-accent)",
  className,
  centered = false,
}) => {
  const spinner = (
    <Spinner
      boxSize={`${size}px`}
      thickness="3px"
      color={normalizeColor(color)}
      className={className}
    />
  );

  if (!centered) return spinner;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        minHeight: "160px",
      }}
    >
      {spinner}
    </div>
  );
};

export default LoadingSpinner;
