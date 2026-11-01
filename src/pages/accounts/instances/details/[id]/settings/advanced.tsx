// 「账户 → 实例管理」内嵌路由：页面组件实现在 `src/views/instances` 下，路由本身只是再导出，
// 额外挂上账户页的三个页签（见 _app.tsx 的布局映射）。
export { default } from "@/views/instances/details/[id]/settings/advanced";
