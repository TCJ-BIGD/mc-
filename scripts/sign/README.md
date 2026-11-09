# SDCL 代码签名说明

> 目标：让 Windows 安装包 `SDCL_*_x64-setup.exe` 带数字签名，减少"未知发布者"提示。
> 现状：项目**尚未**接入任何签名证书。本目录提供自签名测试脚本，以及"要真证书该走哪条路"的说明。

---

## 一、先说清楚：自签名 ≠ 消除警告

| 方式 | 谁签发 | 你要花什么 | 别人电脑上的效果 |
|---|---|---|---|
| **自签名（本脚本）** | 你自己 | 免费 | ❌ 仍弹"未知发布者"（除非对方手动信任你的证书），仅适合本机/内部测试 |
| **SignPath.io** | SignPath（免费给开源） | 免费，需申请 | ✅ 受信任，无警告（需把项目接进它的 CI） |
| **Azure Trusted Signing** | 微软 | 约 $9.99/月 + 组织验证 | ✅ 受信任 |
| **商业 OV 证书** | Sectigo/DigiCert/SSL.com 等 | 约每年数百~数千元 + 资质审核 | ✅ 受信任（知名度越高越稳） |
| **商业 EV 证书** | 同上 | 最贵 | ✅ 立即获得较高 SmartScreen 信誉 |

结论：**想发给同学/学校用且不吓人，只能选下面四行里的一个（SignPath / Azure / OV / EV）。**
自签名脚本只是让你把"签名—验签"流程跑通，或供内部使用。

> 补充：既然启动器准备冠名学校，可考虑由**学校作为主体**申请 OV 证书或加入
> Azure Trusted Signing——报名义、资质审核的资料学校那边都有，比个人申请顺。

---

## 二、自签名流水线怎么用（测试 / 内部）

脚本：[`self-sign.ps1`](./self-sign.ps1)（纯 PowerShell，**不需要装 Windows SDK / signtool**）

### 1. 只生成证书（不签名）

```powershell
powershell -ExecutionPolicy Bypass -File scripts/sign/self-sign.ps1 -NoSign
```

会在当前目录生成：
- `sdcl-selfsigned.pfx`（含私钥，**不要提交到 git**）
- `sdcl-selfsigned.cer`（公钥）

### 2. 打包后再签名

```bash
pnpm tauri build
powershell -ExecutionPolicy Bypass -File scripts/sign/self-sign.ps1
```

脚本会递归签名 `src-tauri/target/release/bundle` 下所有 `.exe`。

### 3. 让本机"信得过"（可选，仅本机）

```powershell
powershell -ExecutionPolicy Bypass -File scripts/sign/self-sign.ps1 -Trust
```

把公钥证书装进本机 `CurrentUser\Root`。**只对本机生效**，别人的电脑无效。

### 4. 验证签名是否成功

```powershell
Get-AuthenticodeSignature .\src-tauri\target\release\bundle\nsis\SDCL_*_x64-setup.exe | Format-List Status,SignerCertificate
```

`Status` 应为 `Valid`（本机已信任时）。

---

## 三、将来换成真证书（推荐路径）

拿到 CA / SignPath / Azure 的证书后，只需把签名步骤换成对应的方式，二选一：

- **用证书指纹**：在 `src-tauri/tauri.conf.json` 的 `bundle.windows` 里加
  `"certificateThumbprint": "<证书指纹>"`、`"digestAlgorithm": "sha256"`、
  `"timestampUrl": "http://timestamp.digicert.com"`，之后 `pnpm tauri build` 自动签名。
- **用 PFX**：CI 里导入 `.pfx`，用 `signtool sign /f cert.pfx /p <密码> /tr <时间戳> /td sha256 <exe>`。

> 注意：把证书指纹写死进 `tauri.conf.json` 会让**没有该证书的机器/CI 打包失败**，
> 所以真证书建议只在发布流水线（GitHub Actions secrets）里注入，而不要硬编码进仓库。

---

## 四、安全提醒

- `*.pfx` 含私钥，**绝不能提交进仓库**（已在 `.gitignore` 中忽略）。
- 自签脚本生成的证书仅用于测试；正式分发请务必换成受信任 CA 证书。
