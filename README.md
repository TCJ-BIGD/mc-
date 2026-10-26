<img src="docs/figs/banner.png" alt="SDCL" />

# SDCL

SDCL 是一款基于 [SJMCL](https://github.com/UNIkeEN/SJMCL) 二次开发的 Minecraft 启动器。

> **关于本项目**
>
> - 本项目基于 SJMCL 修改而来，**不是** SJMCL 官方发行版，也不代表 SJMCL 团队。
> - 原始项目仓库：<https://github.com/UNIkeEN/SJMCL>
> - 本项目遵循 [GNU General Public License v3.0](LICENSE)（含附加条款 [LICENSE.EXTRA](LICENSE.EXTRA)）开源。
>
> NOT AN OFFICIAL MINECRAFT SERVICE. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

## 功能

SDCL 继承了 SJMCL 的核心能力：

- **实例管理**：支持多个游戏目录与实例，可集中管理各实例的存档、模组、资源包、光影、截图等资源与设置。
- **资源下载**：支持从 CurseForge 与 Modrinth 下载游戏本体、模组加载器、各类游戏资源与整合包。
- **多账户体系**：内置微软登录与第三方认证服务器支持，兼容 Yggdrasil Connect 提案的 OAuth 登录流程。
- **外部协作**：通过 DeepLink 与 MCP 服务与外部网页、应用、Agent 服务协作。
- **扩展系统**：支持扩展开发，为启动器增加更多特性。

> 部分功能可能受地区、平台或发行方式限制。

### Built with

[![Tauri](https://img.shields.io/badge/Tauri-v2-FFC131?style=for-the-badge&logo=tauri&logoColor=white&labelColor=24C8DB)](https://tauri.app/)
[![Next JS](https://img.shields.io/badge/next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Chakra UI](https://img.shields.io/badge/chakra_ui-v2-38B2AC?style=for-the-badge&logo=chakraui&logoColor=white&labelColor=319795)](https://v2.chakra-ui.com/)

前端使用 Next.js + React + Chakra UI，后端使用 Tauri 2 + Rust。

## 开发

克隆仓库并安装依赖：

```bash
pnpm install
```

以开发模式运行：

```bash
pnpm tauri dev
```

构建发行版：

```bash
pnpm tauri build
```

## 版权与许可

本项目基于 SJMCL 修改，原始项目版权归 SJMCL Team 所有：

- SJMCL 仓库：<https://github.com/UNIkeEN/SJMCL>
- 原始版权声明：Copyright © 2024-2026 SJMCL Team.

本项目的修改部分版权归 SDCL 贡献者所有。

依据 GPLv3 第 7 条，SJMCL 要求分发修改版本时同时遵守 [LICENSE.EXTRA](LICENSE.EXTRA) 附加条款，包括使用与 SJMCL / SJMC Launcher 不同的软件名，并在 README、发行页面、支持文档及软件「关于」页中明确说明本程序基于 SJMCL 并给出来源仓库 URL。

软件以 [GNU General Public License v3.0](LICENSE) 分发。
