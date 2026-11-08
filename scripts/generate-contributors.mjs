// 从 git 历史生成「关于 → 开发者名单」的静态贡献者数据。
// 去重口径：同一人多个邮箱/昵称合并为一个 GitHub 身份；排除机器人（[bot]）
// 与 AI 助手（Copilot / Codex / Claude）。
//
//   node scripts/generate-contributors.mjs
//
// 产出 src/data/contributors.ts（提交进仓库的静态数据，运行时不联网）。
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// 个人邮箱 → GitHub 用户名（同一人用个人邮箱提交时的归一化映射）
const EXTRA_HANDLES = {
  "sunyujie@sjtu.edu.cn": "UNIkeEN",
  "linhk1606@outlook.com": "Reqwey",
  "824987073@qq.com": "SundayChen",
  "toolmanp@tlmp.cc": "ToolmanP",
  "hsxmark@outlook.com": "HsxMark",
  "1773701277@qq.com": "fangtiancheng",
  "czq666@sjtu.edu.cn": "VhahahaV",
  "xun_ying123@163.com": "xunying123",
  "1357310795@qq.com": "1357310795",
  "zhujinxuan2005@163.com": "ModistAndrew",
  "zhzx0124@foxmail.com": "Nova-Squ1",
  "DragonRock37@outlook.com": "DragonRock37",
};

const EXTRA = Object.fromEntries(
  Object.entries(EXTRA_HANDLES).map(([k, v]) => [k.toLowerCase(), v])
);

const AI_NAMES = new Set([
  "copilot",
  "codex",
  "claude",
  "claude opus 4.8",
]);
const AI_EMAILS = new Set([
  "codex@openai.com",
  "claude@anthropic.com",
  "noreply@anthropic.com",
]);

const ghFromEmail = (email) => {
  const m = email.match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i);
  return m ? m[1] : null;
};

const isBotOrAi = (name, email) => {
  const nl = name.trim().toLowerCase();
  const el = email.trim().toLowerCase();
  if (/\[bot\]/i.test(name)) return true;
  if (AI_NAMES.has(nl)) return true;
  if (AI_EMAILS.has(el)) return true;
  if (/copilot|dependabot|github-actions/.test(el)) return true;
  return false;
};

// 清掉名称里不可见的控制/双向格式字符
const cleanName = (s) =>
  s
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const raw = execSync("git shortlog -sne --all", {
  encoding: "utf8",
  maxBuffer: 1024 * 1024 * 8,
});

/** @type {Map<string, {names: Map<string, number>, commits: number, github?: string}>} */
const groups = new Map();

for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^\s*(\d+)\s+(.*?)\s+<(.+?)>\s*$/);
  if (!m) continue;
  const commits = parseInt(m[1], 10);
  const name = cleanName(m[2]);
  const email = m[3].trim();
  if (!name) continue;
  if (isBotOrAi(name, email)) continue;

  const ghRaw = ghFromEmail(email);
  const gh = ghRaw || EXTRA[email.toLowerCase()] || null;
  const key = gh ? `gh:${gh.toLowerCase()}` : `em:${email.toLowerCase()}`;

  if (!groups.has(key)) groups.set(key, { names: new Map(), commits: 0 });
  const g = groups.get(key);
  g.commits += commits;
  g.names.set(name, (g.names.get(name) || 0) + commits);
  if (gh) g.github = gh; // 保留首次出现的大小写
}

// 二次合并：显示名完全相同的分组（如同一人用两个个人邮箱）并成一个
const byName = new Map();
for (const g of groups.values()) {
  const best = [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const nkey = best.toLowerCase();
  if (!byName.has(nkey)) {
    byName.set(nkey, { ...g, names: new Map(g.names) });
  } else {
    const t = byName.get(nkey);
    t.commits += g.commits;
    for (const [n, c] of g.names) t.names.set(n, (t.names.get(n) || 0) + c);
    if (!t.github && g.github) t.github = g.github;
  }
}

const list = [...byName.values()]
  .map((g) => {
    const best = [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return { name: best, github: g.github || undefined, commits: g.commits };
  })
  .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));

// 展示名：有 GitHub 身份就用手柄（开发者更熟悉），否则用名字
const rows = list.map((c) => ({
  label: c.github || c.name,
  github: c.github,
  commits: c.commits,
}));

console.log(`总计 ${rows.length} 位贡献者`);
for (const r of rows) {
  console.log(
    `${String(r.commits).padStart(4)}  ${r.label}${r.github ? `  (@${r.github})` : ""}`
  );
}

const ts = `// 本文件由 scripts/generate-contributors.mjs 从 git 历史生成，请勿手改。
// 展示名优先用 GitHub 用户名，没有 GitHub 身份时用提交者名字。

export interface Contributor {
  /** 展示名（GitHub 用户名或提交者名字） */
  label: string;
  /** GitHub 用户名，用于链接到主页；无则为 undefined */
  github?: string;
  /** 提交次数，用于排序（从多到少） */
  commits: number;
}

export const CONTRIBUTORS: Contributor[] = ${JSON.stringify(rows, null, 2)};
`;

const outDir = join(process.cwd(), "src", "data");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "contributors.ts");
writeFileSync(outFile, ts, "utf8");
// 交给 prettier 统一格式，避免 lint-staged 的 --max-warnings=0 因格式告警拦截提交
try {
  execSync("pnpm exec prettier --write src/data/contributors.ts", {
    stdio: "ignore",
  });
} catch {
  /* prettier 不可用时退回未格式化版本 */
}
console.log(`\n已写入 src/data/contributors.ts`);
