/**
 * 实例管理只有一个界面：「账户 → 实例管理」，即 `/accounts/instances/...`。
 * 页面顶部保留账户的三个页签（角色 / 世界 / 实例管理）。
 *
 * 旧的 `/instances/...` 路由已彻底移除（无兼容跳转页），所有内部链接
 * 统一用这里的常量拼接，不要再写死 `/instances`。
 */
export const ACCOUNTS_INSTANCES_BASE = "/accounts/instances";

/** 例：`/accounts/instances/details/[id]/overview` 的列表页 → `/accounts/instances/list` */
export const getInstancesBasePath = (): string => ACCOUNTS_INSTANCES_BASE;

/** 判断某个 asPath 是否落在实例管理树里（用于高亮/历史恢复） */
export const isInstancesPath = (path: string): boolean =>
  path === ACCOUNTS_INSTANCES_BASE ||
  path.startsWith(`${ACCOUNTS_INSTANCES_BASE}/`);
