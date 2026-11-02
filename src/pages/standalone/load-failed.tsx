import LoadFailedPage from "@/components/special/load-failed";

// 加载失败 / 断网趣味页（含小青蛙跑酷）。
// 预览：dev 下访问 /standalone/load-failed，或在任意路由加 ?frog=1。
const LoadFailedStandalone: React.FC = () => {
  return <LoadFailedPage />;
};

export default LoadFailedStandalone;
