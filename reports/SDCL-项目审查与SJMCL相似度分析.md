# SDCL 项目审查与 SJMCL 相似度分析

> 审查日期：2026-10-26
> 审查方式：静态代码走查 + git 历史 + 文件结构比对（未做真机运行）
> 结论先行：**SDCL 是 SJMCL 的二次开发分支（fork），代码相似度极高（≥95%），本质是对 SJMCL 的"重命名 + 视觉换肤 + 部分功能裁剪 + 针对性安全加固"，而非从零实现。**

---

## 一、项目是什么

| 项 | 内容 |
|---|---|
| 项目名 | SDCL（基于 SJMCL 二次开发的 Minecraft 启动器） |
| 技术栈 | 前端 Next.js 16 + React 18 + Chakra UI v2；后端 Tauri 2 + Rust 2024 Edition |
| 版本 | 1.3.2（与 SJMCL 上游 1.3.2 同步） |
| 许可 | GPLv3.0 + 附加条款（LICENSE.EXTRA），要求使用不同软件名并声明来源 |
| 源码规模 | 前端 ≈ 42,158 行（ts/tsx）；后端 ≈ 27,910 行（Rust）；合计约 7 万行 |
| 跟踪文件 | 591 个 |

SDCL 在 README、关于页（`src/pages/settings/about.tsx`）均正确声明"基于 SJMCL 二次开发 / Based on SJMCL"并给出上游仓库链接，**满足 GPLv3 附加条款的署名要求**。

---

## 二、与 SJMCL 的相似度评估

### 2.1 判定依据（强证据）

1. **Git 来源同源**：`git remote` 指向 `https://gitcode.com/gh_mirrors/sj/SJMCL.git`（SJMCL 官方镜像）；`git log` 最新提交即为 SJMCL 上游 commit `#2066`。SDCL 没有自己的提交历史，而是在 SJMCL 代码之上叠加**未提交的工作区修改**。
2. **目录结构完全一致**：`src/`（pages/components/contexts/hooks/layouts/services/models/locales/styles/enums/utils）与 `src-tauri/src/`（account/discover/extension/instance/intelligence/launch/launcher_config/resource/tasks/utils）与 SJMCL 的 `AGENTS.md` 描述逐一对齐，分层方式相同。
3. **代码改动量极小**：`git diff --stat` 显示仅 **72 个文件 / +1532 / -1425 行**（约 3k 行净改动），相对约 7 万行源码占比 **≈4%**。
4. **上游痕迹大量保留**：96 个源文件仍包含字面量 `SJMCL`；`crates/` 仍名为 `sjmcl-macros`、`sjmcl-types`；`Cargo.toml` 的 `repository` 仍指向 `github.com/UNIkeEN/SJMCL`；`.agents/skills/` 仍带 `sjmcl-` 前缀；`CHANGELOG.md` 仍是 SJMCL 上游变更日志（未维护 SDCL 自己的）。

### 2.2 定量结论

| 维度 | 相似度 | 说明 |
|---|---|---|
| 代码逻辑/架构 | ~95%+ | 几乎全部沿用 SJMCL，仅少量安全加固与功能微调 |
| 文件结构 | 100% | 目录布局与分层与 SJMCL 一致 |
| 品牌/命名 | 部分（~30%） | 仅 productName/identifier/包名改为 SDCL，crate 名、代码内字符串、skill 名、CHANGELOG 未改 |
| 视觉风格 | 已自定义 | 引入 liquid-glass 主题，chakra-theme/globals.css 等大幅改写 |
| 功能集 | 略少于上游 | 移除 help 页、简化 general/extension 设置、移除两个 tools 子模块 |

**综合判断：这是 SJMCL 的一个"换皮 + 轻量定制"分支，相似度极高，不属于独立项目。**

---

## 三、SDCL 实际改了什么（改动清单归类）

### 3.1 品牌与配置（根目录 + 后端标识）
- `README.md`（−200 余行重写，改为 SDCL 说明）、`next.config.ts`、`package.json`（name=sdcl）
- `src-tauri/Cargo.toml`：package name=SDCL，但 `repository` 仍指向上游、workspace 仍含 `sjmcl-macros/sjmcl-types`
- `src-tauri/tauri.conf.json` 及平台 conf：`productName="SDCL"`、`identifier="cn.sdcl.launcher"`
- `capabilities/default.json`、`desktop.json`：权限清单调整（11 行改动）

### 3.2 后端安全加固（11 个 .rs 文件，约 200 行增量）
对应 `e2e-verification-report.md` 中已落地修复：
- `intelligence/mcp_server/launcher/mod.rs`（+110）：MCP token 处理加固
- `instance/helpers/modpack/modrinth.rs`（+29）：Modrinth 路径穿越防护
- `tasks/download.rs`：下载目标父目录 `create_dir_all` 防 panic
- `launcher_config/`：updater、models、commands 调整；`lib.rs`、`command_generator.rs`、`utils/fs.rs`、`utils/web.rs` 令牌脱敏等
- `instance/commands.rs`、`modpack/multimc.rs`：小修

### 3.3 前端视觉换肤（重点改动区）
- `styles/chakra-theme.ts`（+130）、`styles/globals.css`（+93）、`styles/liquid-glass.module.css`（新增）、`head-navbar.module.css`、`card.module.css`、`logo-title.module.css`、`launch.module.css`：引入"液态玻璃"视觉风格
- `layouts/main-layout.tsx`（136 行变动）、`styles/` 多文件重排

### 3.4 前端功能调整
- `pages/downloads.tsx`（+207）：下载页大幅扩展（疑似自定义镜像/CDN 或下载增强）
- 设置页精简：`settings/help.tsx`（−74，整页移除）、`settings/general.tsx`（−84）、`settings/about.tsx`（−74）、`settings/extension/index.tsx`（−53）
- i18n：7 个语言文件（en/es/fr/ja/lzh/zh-Hans/zh-Hant）均被改写（各 ~140 行，多为品牌文本与裁剪项同步）
- 组件微调：`selectable-button.tsx`、`dev-toolbar.tsx`、`head-navbar-v2.tsx`、`logo-title.tsx`、`launch-process-modal.tsx`、`poster-card.tsx`、`skin-preview.tsx`

### 3.5 已移除内容
- `tools/create-extension-CLI`、`tools/vscode-extension`：git 子模块指针已删除（diff 显示 `1 -`）

---

## 四、文件内容整理（目录清单与职责）

### 4.1 根目录关键文件
| 文件 | 职责 |
|---|---|
| `README.md` | 项目说明（已改写为 SDCL） |
| `AGENTS.md` | AI 编程助手项目上下文（沿用 SJMCL 指南，未改） |
| `CLAUDE.md` | 仅一行 `AGENTS.md` 重定向 |
| `CHANGELOG.md` | ⚠️ 仍是 SJMCL 上游变更日志，未维护 SDCL 自己的 |
| `e2e-verification-report.md` | SDCL 自有：下载+启动链路静态验证报告 |
| `package.json` | 前端依赖与脚本（name=sdcl, v1.3.2） |
| `启动SDCL.bat` | Windows 开发启动脚本 |
| `next.config.ts` / `next-i18next.config.mjs` / `eslint.config.mjs` / `tsconfig.json` | 前端构建/国际化/规范配置 |
| `install.sh` | Linux 安装脚本 |
| `PKGBUILD` / `snapcraft.yaml` | Arch / Snap 打包配置 |

### 4.2 前端 `src/`
| 目录/文件 | 职责 |
|---|---|
| `pages/` | 路由页：index(启动)、accounts、discover、downloads、instances、launch、settings、extension、standalone、404 |
| `components/` | UI 组件：common、modals、extension、special、dev 及大量业务组件（navbar、实例卡、皮肤预览等） |
| `contexts/` | React Context（含 extension 宿主 host.tsx，被 SDCL 改写 +82） |
| `hooks/` | 自定义 hooks（deep-link、drag-and-drop 等被 SDCL 微调） |
| `layouts/` | 页面布局封装 |
| `services/` | 前端服务层，封装对 Tauri 后端的 `invoke` 调用（与后端 commands.rs 一一对应） |
| `models/` | 数据模型（config.ts 被改写） |
| `locales/` | 8 个语言文件 + index.ts（被 SDCL 批量改写） |
| `styles/` | Chakra 主题、CSS 模块（liquid-glass 换肤核心） |
| `enums/` `utils/` | 枚举定义、工具函数 |

### 4.3 后端 `src-tauri/`
| 目录 | 职责 |
|---|---|
| `src/lib.rs` `main.rs` | 应用入口与 Tauri 注册（被 SDCL 微调） |
| `src/account/` | 账户：微软登录、离线、第三方(Yggdrasil)、Authlib Injector、HMCL/MultiMC 导入、好友 |
| `src/discover/` | Minecraft 新闻与社区内容发现 |
| `src/extension/` | 扩展系统 |
| `src/instance/` | 实例管理与资源（modpack 导入被 SDCL 加固） |
| `src/intelligence/` | 智能能力与 MCP 集成（mcp_server 被 SDCL 重点加固 +110） |
| `src/launch/` | 启动流程（command_generator 等） |
| `src/launcher_config/` | 启动器配置、更新器（被 SDCL 改写） |
| `src/resource/` | 资源搜索与下载（CurseForge/Modrinth） |
| `src/tasks/` | 后台下载任务系统（download.rs 防 panic 修复） |
| `src/utils/` | 后端工具（fs/web 被 SDCL 微调） |
| `crates/sjmcl-types` `crates/sjmcl-macros` | ⚠️ 仍沿用 SJMCL crate 名 |

### 4.4 其他目录
| 目录 | 职责 |
|---|---|
| `cli/` | Rust 编写的配套 CLI（通过 MCP 操作应用本体） |
| `scripts/` | game(版本/模组数据维护)、locale(国际化检查)、release(打包/更新日志)、version(版本检查) |
| `docs/` | 多语言文档 + `figs/`(banner、partners 合作伙伴 logo) |
| `tools/` | 开发工具（create-extension-CLI、vscode-extension 子模块已被移除） |
| `.agents/skills/` | 仓库级 Agent 技能（`sjmcl-commit-msg` 等，仍带 sjmcl 前缀） |
| `public/` | 前端静态资源 |
| `out/` | 构建产物 |

---

## 五、需要关注的问题（遗留事项）

1. **重命名不彻底（合规风险）**：`CHANGELOG.md` 仍是 SJMCL 上游日志；96 个源文件、crate 名、`.agents/skills` 前缀、Cargo `repository` 仍指向 SJMCL。若对外发布，建议补齐 SDCL 自有 CHANGELOG 并统一命名（GPLv3 附加条款要求使用不同软件名）。
2. **改动未提交**：所有 SDCL 定制均为未提交工作区修改，无独立版本历史，不利于追溯与后续合入上游更新。
3. **已移除子模块**：`tools/create-extension-CLI`、`tools/vscode-extension` 子模块指针被删除，若需扩展开发能力需重新接入。
4. **与上游同步成本**：因基于 SJMCL 镜像直接改工作区，后续拉取 SJMCL 上游更新时会产生大量冲突，需规划 rebase/merge 策略。

---

## 六、建议

- 将当前工作区修改提交为 SDCL 自己的首个分支 commit，建立独立版本线。
- 补齐 `CHANGELOG.md`（改为 SDCL 变更记录）并逐步替换代码内 `SJMCL` 字面量与 crate 名（可保留对上游的署名注释）。
- 评估是否需要恢复 `tools/` 两个子模块，或确认其为有意裁剪。
- 如需持续跟进 SJMCL 上游，建议改用 `git remote add upstream` + 定期 merge，而非直接在工作区打补丁。
