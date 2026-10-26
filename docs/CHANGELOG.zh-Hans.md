[English](../CHANGELOG.md) · **简体中文**

SDCL 遵循 [语义化版本规范 2.0.0](https://semver.org/lang/zh-CN/)。

> SDCL 是基于 [SJMCL](https://github.com/UNIkeEN/SJMCL) 二次开发（fork）的 Minecraft 启动器。
> 依据 GPLv3 附加条款，SDCL 使用与 SJMCL / SJMC Launcher 不同的软件名，并在此声明：本程序基于 SJMCL，来源仓库 <https://github.com/UNIkeEN/SJMCL>。
> 本文件后续条目记录 SDCL **自身的修改**（修改部分版权归 SDCL 贡献者所有）；SJMCL 的原始变更历史请参见上游仓库。

## 1.3.2 (SDCL) — Fork 起点与首批定制
`2026-10-08` · 基于 SJMCL 1.3.2

SDCL 在 SJMCL 1.3.2 基础上进行的定制（修改部分版权归 SDCL 贡献者所有）：
- 🎨 视觉换肤：引入液态玻璃（liquid-glass）主题，重构 Chakra 主题、全局样式与多个组件样式（`chakra-theme`、`globals.css`、`liquid-glass` 等）。
- ⬇️ 下载体验增强：重做下载页为双栏布局并常驻任务面板（`pages/downloads.tsx` 大幅扩展），提升下载过程可见性。
- 🧹 设置精简：移除帮助页、简化通用设置与扩展设置页，收敛与 SDCL 定位不符的项。
- 🛡️ 后端安全加固：MCP token 处理、Modrinth 路径穿越防护、令牌脱敏、下载任务父目录创建防 panic（`tasks/download.rs` 等）。
- 🗑️ 移除上游开发子模块：`tools/create-extension-CLI`、`tools/vscode-extension`。
- 🏷️ 品牌重命名：软件名 SDCL、应用标识符 `cn.sdcl.launcher`；后端 crate 统一为 `sdcl-types` / `sdcl-macros`，CLI 包名 `sdcl-cli`，MCP 服务名 `sdcl-mcp`，Agent 技能前缀 `sdcl-`。
- 📣 作品声明：在关于页新增"SDCL 作品声明"区块，声明修改部分版权归 SDCL 贡献者所有，同时保留法定的"基于 SJMCL"署名。
- 🎉 首次启动欢迎：为首次启动欢迎弹窗加入 SDCL logo 与修改版权声明。
