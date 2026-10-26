**English** · [简体中文](docs/CHANGELOG.zh-Hans.md)

SDCL follows [Semantic Versioning 2.0.0](http://semver.org/).

> SDCL is a Minecraft launcher **based on [SJMCL](https://github.com/UNIkeEN/SJMCL)** (a second-development fork).
> Per the GPLv3 additional terms, SDCL uses a software name different from SJMCL / SJMC Launcher and states here that this program is based on SJMCL, with the origin repository at <https://github.com/UNIkeEN/SJMCL>.
> Entries below record SDCL's **own modifications** (the modified portions are copyrighted by SDCL contributors). For SJMCL's original change history, please refer to the upstream repository.

## 1.3.2 (SDCL) — Fork base & first customizations
`2026-10-08` · forked from SJMCL 1.3.2

Customizations SDCL made on top of SJMCL 1.3.2 (the modified portions are copyrighted by SDCL contributors):
- 🎨 Visual reskin: introduced a liquid-glass theme; reworked the Chakra theme, global styles and several component styles (`chakra-theme`, `globals.css`, `liquid-glass`, etc.).
- ⬇️ Download experience: reworked the download page into a two-column layout with an always-visible task panel (`pages/downloads.tsx` heavily expanded) for better download visibility.
- 🧹 Settings cleanup: removed the help page and simplified the general / extension settings pages to drop items that do not fit SDCL's positioning.
- 🛡️ Backend hardening: MCP token handling, Modrinth path-traversal protection, token masking, and a panic fix when creating the download task's parent directory (`tasks/download.rs`, etc.).
- 🗑️ Removed upstream dev submodules: `tools/create-extension-CLI`, `tools/vscode-extension`.
- 🏷️ Branding rename: software name SDCL, app identifier `cn.sdcl.launcher`; backend crates unified to `sdcl-types` / `sdcl-macros`, CLI package `sdcl-cli`, MCP server name `sdcl-mcp`, and agent-skill prefix `sdcl-`.
- 📣 Work declaration: added an "SDCL work declaration" block on the About page stating that the modified portions are copyrighted by SDCL contributors, while keeping the required "based on SJMCL" attribution.
- 🎉 First-run welcome: branded the first-run welcome modal with the SDCL logo and a modification-copyright notice.
