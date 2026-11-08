// 本文件由 scripts/generate-contributors.mjs 从 git 历史生成，请勿手改。
// 展示名优先用 GitHub 用户名，没有 GitHub 身份时用提交者名字。
// 仅统计 fork 起点之后的提交（SDCL 自有贡献者），不含上游 SJMCL 作者。

export interface Contributor {
  /** 展示名（GitHub 用户名或提交者名字） */
  label: string;
  /** GitHub 用户名，用于链接到主页；无则为 undefined */
  github?: string;
  /** 提交次数，用于排序（从多到少） */
  commits: number;
}

export const SDCL_CONTRIBUTORS: Contributor[] = [
  {
    label: "TCJ-BIGD",
    github: "TCJ-BIGD",
    commits: 99,
  },
];
