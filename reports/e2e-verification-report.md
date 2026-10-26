# SDCL 端到端验证报告：最基础的「下载游戏 + 启动运行」

> 验证目标：基于 SJMCL 的 SDCL 启动器，能否完成「创建实例 → 下载游戏文件（客户端/库/资源）→ 启动运行」这一最基础链路。
> 验证方式：静态代码走查（后端 Rust + 前端服务/UI 编排），未做真机/真网络运行（沙箱无 GUI 与 Java 环境）。
> 结论速览：**链路在代码层面已闭环，happy path 无逻辑断点；能否真正跑通取决于环境前置条件，而非缺失功能。**

---

## 一、链路全景（每一步都有实现）

| # | 步骤 | 后端命令 | 文件:行 | 前端编排 |
|---|---|---|---|---|
| 1 | 拉取版本列表 | `fetch_game_version_list` | resource/commands.rs:36 | resource.ts:33 |
| 2 | 创建实例 + 下载游戏文件 | `create_instance` | instance/commands.rs:1039 | instance.ts:69 |
| 3 | 启动状态初始化 | `select_suitable_jre` | launch/commands.rs:54 | launch.ts:23 |
| 4 | 解压 natives + 校验/补文件 | `validate_game_files` | launch/commands.rs:101 | launch.ts:31 |
| 5 | 校验账号 | `validate_selected_player` | launch/commands.rs:218 | launch.ts:41 |
| 6 | 生成命令并启动 | `launch_game` | launch/commands.rs:275 | launch.ts:52 |

前端四步编排在 `components/modals/launch-process-modal.tsx:161-235` 顺序驱动 `selectSuitableJRE → validateGameFiles → validateSelectedPlayer → launchGame`。

---

## 二、逐步骤核查结果

### ✅ 步骤 1 `fetch_game_version_list`
从 Mojang 官方或 BMCLAPI 镜像拉取版本清单，按 `download.source.strategy` 选择源（official/mirror/auto）。无实现缺口。

### ✅ 步骤 2 `create_instance` — 下载编排核心
`commands.rs:1157-1242` 一次性打包下载任务：
- 客户端 jar：`version_path.join("{name}.jar")`（绝对路径，commands.rs:1160）
- libraries：`get_invalid_library_files(...)` 仅补缺失项（commands.rs:1184）
- assets：`get_invalid_assets(...)` 仅补缺失项（commands.rs:1189）
- 可选 Java 自动下载（auto_download_java 开启时，commands.rs:1146）
- 可选 modloader / optifine / modpack
- 汇总后 `schedule_progressive_task_group(...)` 入队下载（commands.rs:1233）

**关键验证点（下载落点）**：`tasks/download.rs:76` 为 `cache_dir.join(param.dest)`。因 Rust `Path::join` 遇到绝对分量会**直接替换 base**，而 `create_instance` 传入的 `dest` 均为绝对路径，故文件会正确写入实例目录，而非缓存目录。**下载机制正确。**

### ✅ 步骤 3 `select_suitable_jre`
`commands.rs:87` 正确地把 instance / client_info / selected_java 推入 `launching_queue_state`（启动状态初始化），后续步骤均依赖此状态。无缺口。

### ✅ 步骤 4 `validate_game_files`
- 解压 natives（commands.rs:152）
- `get_invalid_library_files` / `get_invalid_assets` 按 `FileValidatePolicy`（Normal/Full/Disable）补缺失文件
- assets 索引 `get_invalid_assets`（file_validator.rs:485）经 `load_asset_index`（asset_index.rs:24）**按需下载索引文件**，再逐对象校验/下载 —— 资源索引这一经典断点已正确处理
- 缺失文件再次 `schedule_progressive_task_group` 入队；全部齐备则返回 `Ok` 并 `prepare_legacy_assets`
- 即使步骤 2 下载未完，本步骤是启动前的兜底补丁

### ✅ 步骤 5 `validate_selected_player`
读取当前选中玩家。**前置：必须已创建并选中账号**（离线账号最简单，见 §四）。离线/第三方各有处理逻辑，无实现缺口。

### ✅ 步骤 6 `launch_game`
`commands.rs:312` 生成 classpath + 参数；`commands.rs:327` 以 `Command::new(java)` + `.args()` 启动（argv 方式，**无 shell 注入**）；`commands.rs:351` 用 `spawn()` 并监听进程。无缺口。

---

## 三、重点核查的边界/潜在崩溃点（均已排除）

| 疑点 | 位置 | 结论 |
|---|---|---|
| `priority_list[0]` 空列表越界 panic | launch/commands.rs:170 等 | **安全**：`get_source_priority_list`（misc.rs:15）对所有分支均返回非空 `Vec`，永不空。 |
| `GraphicsApi::Default => unreachable!()` | command_generator.rs:522 | **安全**：被 `if api != Default`（512 行）守卫挡在 match 外，是死代码，不会命中。 |
| 资源索引遗漏导致 assets 全废 | file_validator.rs:495 | **已处理**：`load_asset_index` 负责下载索引。 |
| 下载绝对路径被拼到缓存目录 | download.rs:76 | **已处理**：`Path::join` 绝对分量替换 base，落点正确。 |
| 下载目标父目录不存在 panic | download.rs:198 | **已修复**（本轮）：`if let Some(p)=parent { create_dir_all(p) }`。 |

---

## 四、真正决定「能否跑通」的前置条件（非代码缺陷）

静态分析确认**代码通路完整**，但首次真正运行需要以下环境就绪：

1. **至少一个游戏目录已配置** — `local_game_directories` 为空时由 `launcher_config/helpers/misc.rs:65` 注入默认项，通常开箱即有；若被清空需手动添加。
2. **已创建并选中账号** — 最简单的是**离线账号**：`add_player_offline`（account/commands.rs:60）；或登录 Microsoft / 第三方验证服务器。无账号时步骤 5 报错。
3. **Java 可用** — `auto_download_java` 默认开启时会自动下载对应版本 Java（步骤 2 已含）；若关闭则需本机预装并在设置中指定。无 Java 时步骤 3 报 `NoSuitableJava`。
4. **网络可达** — 需能访问 Mojang 官方源或 BMCLAPI 镜像；`strategy=auto` 按大陆 IP 自动择优。内网/离线环境会卡在下载。
5. **下载源策略正确** — 设置中 `download.source.strategy` 需为 official / mirror / auto 之一。

---

## 五、结论与建议

**结论**：最基础的「下载游戏 + 启动运行」链路在 SDCL 中**已经完整实现**，后端命令、前端服务、UI 编排三层齐全，happy path 未发现逻辑断点。当前「项目没做完」的感知大概率来自**未跑通的前置条件**（账号/Java/目录/网络），而非功能缺失。

**建议的下一步（真机冒烟测试，静态分析无法替代）**：
1. 启动应用 → 设置里确认游戏目录存在、下载源=auto。
2. 账号页创建**离线账号**并选中。
3. 新建一个**原版（vanilla）实例**，等待下载进度完成。
4. 点启动 → 观察 `launch-process-modal` 四步是否走完、游戏窗口是否出现。
5. 若某步失败，把报错贴给我，我按「那一步」精准定位修 bug（而不是重写已有逻辑）。

> 备注：本报告中已落地的防御性修复（MCP token、Modrinth 路径穿越、令牌脱敏、下载 panic）均不影响此链路；前端/后端 `cargo build` + `next build` 均已验证通过。
