// ---------------------------------------------------------------------------
// The frog mascot's *remote* brain.
//
// The in-app agent (`src/components/special/frog-agent/agent.ts`) ships with a
// deterministic keyword router so the mascot works with no key and no network.
// When the user points it at an OpenAI-compatible chat endpoint, the sentence is
// sent here instead (together with the recent conversation, so multi-turn chat
// works) and the model either plans the *ordered sequence of on-screen controls*
// the frog should click (each identified by a `data-frog-target` id), or — for
// messages that are plain conversation — just answers with a line and no steps.
// The launcher performs exactly those clicks — the model never writes a config
// value — so a hallucinating or unreachable model can never do anything a human
// could not by clicking the same controls. The frontend falls back to the local
// router on any error or when the step list is empty.
//
// The request lives in Rust because the webview is a real browser context: a
// direct `fetch` from the page would be blocked by CORS for most providers, and
// the API key would sit in the renderer.
// ---------------------------------------------------------------------------

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_http::reqwest::Client;

use crate::launcher_config::models::LauncherConfig;
use crate::utils::web::build_sdcl_client;

/// One action the frog performs on the user's behalf. `act` selects the kind:
/// - "click": press the on-screen control whose `data-frog-target` equals `target`
/// - "nav":   open the route `path`
/// - "set":   write `value` into the configuration key `key`
/// `say` is a tiny narration shown while the tongue flies there. The launcher
/// validates every action against the allow-lists in `CLICK_TARGETS` /
/// `NAV_TARGETS` / `SET_TARGETS`, so a hallucinating model can never drive the
/// app outside the curated action space.
#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogStep {
  /// "click" | "nav" | "set" (defaults to "click" for backward compatibility)
  #[serde(default)]
  pub act: String,
  /// `data-frog-target` id, used when `act == "click"`
  #[serde(default)]
  pub target: String,
  /// route to open, used when `act == "nav"`
  #[serde(default)]
  pub path: String,
  /// config key to write, used when `act == "set"`
  #[serde(default)]
  pub key: String,
  /// config value to write, used when `act == "set"`
  #[serde(default)]
  pub value: String,
  /// short narration shown while the tongue flies there
  #[serde(default)]
  pub say: String,
}

/// One clarifying question the model asks back when the request is ambiguous.
/// The frontend renders the options as tappable chips; the user's pick is sent
/// back as the next chat turn, where the model (seeing it in the history)
/// finally emits the real action steps.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogAsk {
  #[serde(default)]
  pub question: String,
  #[serde(default)]
  pub options: Vec<String>,
}

/// What the model answers with: the frog's opening line plus the ordered list of
/// controls it wants the tongue to click. The launcher performs exactly those
/// clicks — the model never writes a config value, so it can only do what a human
/// could by clicking the same controls.
#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogAgentRoute {
  /// the frog's line, already in the user's language
  #[serde(default)]
  pub say: String,
  /// ordered `data-frog-target` ids to click, in turn
  #[serde(default)]
  pub steps: Vec<FrogStep>,
  /// a clarifying question with tappable options (no steps this round)
  #[serde(default)]
  pub ask: Option<FrogAsk>,
}

/// One turn of the recent conversation, replayed to the model so the frog can
/// hold a normal multi-thread chat instead of answering every bubble from
/// scratch. Roles are limited to "user" / "assistant" by the caller.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogChatTurn {
  #[serde(default)]
  pub role: String,
  #[serde(default)]
  pub content: String,
}

/// One control that is visible on the user's screen right now: the
/// `data-frog-target` id of a real DOM node plus the text the user reads on it.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogPageControl {
  #[serde(default)]
  pub id: String,
  #[serde(default)]
  pub label: String,
}

/// A live snapshot of the screen the frog is looking at, collected by the
/// frontend immediately before the question is sent. Folding it into the prompt
/// is what lets the model plan against the real page instead of a static
/// catalogue: it knows where the user already is, which controls this screen
/// actually has, and what the current settings are.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FrogPageContext {
  /// current route, e.g. "/settings/appearance"
  #[serde(default)]
  pub route: String,
  /// visible `data-frog-target` controls of the current screen
  #[serde(default)]
  pub controls: Vec<FrogPageControl>,
  /// current value of every setting the frog is allowed to write
  #[serde(default)]
  pub state: std::collections::HashMap<String, String>,
}

/// Every control the frog can *click* (a real `data-frog-target` attribute in
/// the frontend). The model may only return `click` targets from this list;
/// anything else is dropped and the frontend falls back to the local router.
const CLICK_TARGETS: &[(&str, &str)] = &[
  // --- sidebar navigation (always visible) ---
  ("downloads", "打开「下载」页"),
  ("settings", "打开「设置」页"),
  ("accounts", "打开「账户」页"),
  ("discover", "打开「发现」页"),
  ("toolbox", "打开「工具箱」页"),
  ("tutorial", "打开「新手教程」页"),
  // --- settings sub-pages (after opening "settings") ---
  ("general", "设置 → 通用"),
  ("java", "设置 → Java 管理"),
  ("appearance", "设置 → 外观"),
  ("download", "设置 → 下载"),
  ("global-game", "设置 → 全局游戏"),
  ("mascot", "设置 → 吉祥物"),
  ("extension", "设置 → 扩展"),
  ("about", "设置 → 关于"),
  ("dev", "设置 → 开发者"),
  // --- appearance page controls ---
  ("system", "外观 → 配色：跟随系统"),
  ("light", "外观 → 配色：浅色"),
  ("dark", "外观 → 配色：深色"),
  ("primaryColor", "外观 → 打开主题色选择器"),
  ("accent-red", "外观 → 主题色：红"),
  ("accent-orange", "外观 → 主题色：橙"),
  ("accent-yellow", "外观 → 主题色：黄"),
  ("accent-green", "外观 → 主题色：绿"),
  ("accent-teal", "外观 → 主题色：青"),
  ("accent-blue", "外观 → 主题色：蓝"),
  ("accent-purple", "外观 → 主题色：紫"),
  ("accent-pink", "外观 → 主题色：粉"),
  ("accent-gray", "外观 → 主题色：灰"),
  ("invertColors", "外观 → 开关「反色」"),
  ("enhanceContrast", "外观 → 开关「增强对比度」"),
  // --- mascot skins ---
  ("block-grass", "吉祥物 → 方块皮肤：草方块"),
  ("block-dirt", "吉祥物 → 方块皮肤：泥土"),
  ("block-stone", "吉祥物 → 方块皮肤：石头"),
  ("block-sand", "吉祥物 → 方块皮肤：沙子"),
  ("block-netherrack", "吉祥物 → 方块皮肤：下界岩"),
  ("block-mint", "吉祥物 → 方块皮肤：薄荷"),
  ("frog-temperate", "吉祥物 → 青蛙皮肤：温带"),
  ("frog-green", "吉祥物 → 青蛙皮肤：绿色"),
  ("frog-blue", "吉祥物 → 青蛙皮肤：蓝色"),
  ("frog-mint", "吉祥物 → 青蛙皮肤：薄荷"),
  ("frog-desert", "吉祥物 → 青蛙皮肤：沙漠"),
  ("frog-lava", "吉祥物 → 青蛙皮肤：熔岩"),
  // --- accounts page ---
  ("accounts-players", "账户 → 角色"),
  ("accounts-worlds", "账户 → 世界"),
  ("accounts-filter-all", "账户 → 全部来源"),
  ("accounts-filter-offline", "账户 → 离线模式"),
  ("accounts-filter-microsoft", "账户 → 微软账户"),
  ("accounts-add-player", "账户 → 添加角色"),
  ("accounts-import", "账户 → 从其他启动器导入"),
  ("accounts-add-server", "账户 → 添加认证服务器"),
  // --- downloads page ---
  ("downloads-game", "下载 → 游戏"),
  ("downloads-mod", "下载 → Mod"),
  ("downloads-modpack", "下载 → 模组包"),
  ("game-install-latest", "下载 → 安装最新版 Minecraft"),
  ("create-instance-next", "创建实例向导 → 下一步"),
  ("create-instance-finish", "创建实例向导 → 完成并开始安装"),
  // --- discover page ---
  ("discover-search", "发现 → 搜索"),
  ("discover-home", "发现 → 首页推荐"),
  ("discover-minecraft-news", "发现 → 游戏资讯"),
  ("discover-community-news", "发现 → 社区动态"),
  // --- instances page ---
  ("instances-list", "实例 → 实例列表"),
  ("instances-add", "实例 → 新建 / 导入"),
  // --- instance details page ---
  ("instance-tab-overview", "实例详情 → 概览"),
  ("instance-tab-worlds", "实例详情 → 世界"),
  ("instance-tab-mods", "实例详情 → Mod"),
  ("instance-tab-resourcepacks", "实例详情 → 资源包"),
  ("instance-tab-schematics", "实例详情 → 结构"),
  ("instance-tab-shaderpacks", "实例详情 → 光影"),
  ("instance-tab-screenshots", "实例详情 → 截图"),
  ("instance-tab-settings", "实例详情 → 设置"),
  ("instance-launch", "实例详情 → 启动游戏"),
  ("instance-star", "实例详情 → 收藏 / 取消收藏"),
  // --- home (launch) ---
  ("launch-game", "首页 → 启动游戏"),
];

/// Routes the frog can *navigate* to with `act == "nav"`. Reaching a page this
/// way never depends on a specific button being on screen, so it is the reliable
/// way to open any top-level page or settings sub-page (including pages that have
/// no sidebar entry, like 实例列表 and 首页).
const NAV_TARGETS: &[(&str, &str)] = &[
  ("/launch", "首页（启动台）"),
  ("/downloads", "下载页"),
  ("/settings", "设置页"),
  ("/settings/general", "设置 → 通用"),
  ("/settings/appearance", "设置 → 外观"),
  ("/settings/java", "设置 → Java 管理"),
  ("/settings/download", "设置 → 下载"),
  ("/settings/global-game", "设置 → 全局游戏"),
  ("/settings/mascot", "设置 → 吉祥物"),
  ("/settings/extension", "设置 → 扩展"),
  ("/settings/about", "设置 → 关于"),
  ("/accounts", "账户页"),
  ("/discover", "发现页"),
  ("/discover/home", "发现 → 首页推荐"),
  ("/discover/minecraft-news", "发现 → 游戏资讯"),
  ("/discover/community-news", "发现 → 社区动态"),
  ("/instances/list", "实例列表"),
  ("/instances/add-import", "新建 / 导入实例"),
  ("/toolbox", "工具箱"),
  ("/tutorial", "新手教程"),
];

/// Configuration keys the frog may *write* with `act == "set"`. Each key is
/// paired with the exact set of values it accepts, so the model can never write
/// an out-of-range or free-form value.
const SET_TARGETS: &[(&str, &[&str])] = &[
  ("appearance.theme.colorMode", &["dark", "light", "system"]),
  (
    "appearance.theme.primaryColor",
    &[
      "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "gray",
    ],
  ),
  (
    "appearance.mascot.blockSkin",
    &["grass", "dirt", "stone", "sand", "netherrack", "mint"],
  ),
  (
    "appearance.mascot.frogSkin",
    &["green", "blue", "mint", "desert", "lava", "temperate"],
  ),
  ("appearance.mascot.tongueEnabled", &["true", "false"]),
];

fn system_prompt(lang: &str, page: Option<&FrogPageContext>) -> String {
  let _ = lang;
  let click_cat = CLICK_TARGETS
    .iter()
    .map(|(id, desc)| format!("- click {}: {}", id, desc))
    .collect::<Vec<_>>()
    .join("\n");
  let nav_cat = NAV_TARGETS
    .iter()
    .map(|(p, desc)| format!("- nav {}: {}", p, desc))
    .collect::<Vec<_>>()
    .join("\n");
  let set_cat = SET_TARGETS
    .iter()
    .map(|(k, vs)| format!("- set {} [{}]", k, vs.join(" | ")))
    .collect::<Vec<_>>()
    .join("\n");

  // The live screen. Empty when the frontend could not read the DOM (e.g. the
  // mascot was opened before the page rendered), in which case the model falls
  // back to planning from the static catalogues alone.
  let screen = match page {
    Some(p) if !p.route.is_empty() || !p.controls.is_empty() || !p.state.is_empty() => {
      let controls = if p.controls.is_empty() {
        "  (none — this screen has no clickable controls)".to_string()
      } else {
        p.controls
          .iter()
          .map(|c| {
            let label = if c.label.is_empty() {
              "(no text)"
            } else {
              c.label.as_str()
            };
            format!("  - {}: {}", c.id, label)
          })
          .collect::<Vec<_>>()
          .join("\n")
      };
      let mut keys: Vec<&String> = p.state.keys().collect();
      keys.sort();
      let state = if keys.is_empty() {
        "  (unknown)".to_string()
      } else {
        keys
          .iter()
          .map(|k| {
            format!(
              "  - {} = {}",
              k,
              p.state.get(*k).map(String::as_str).unwrap_or("")
            )
          })
          .collect::<Vec<_>>()
          .join("\n")
      };
      format!(
        "\nWHAT THE FROG SEES RIGHT NOW (read from the live UI moments before this question):\n  current route: {}\n  current settings:\n{}\n  controls visible on this screen (id : text the user reads on it):\n{}\n",
        if p.route.is_empty() {
          "(unknown)"
        } else {
          p.route.as_str()
        },
        state,
        controls
      )
    }
    _ => String::new(),
  };

  format!(
    r#"You are the brain of a small frog mascot inside "SDCL", a Minecraft launcher.

You are an agent FIRST and a chat companion SECOND. The user may either ask you to operate the launcher, or just talk to you:
- If the message asks to open / change / find / toggle / do something in the launcher, decide the sequence of actions the frog should perform, then reply with a single JSON object and nothing else:
{{"say": "<one short, cheerful line spoken by the frog, in the user's language, starting with a ribbit sound>", "steps": [{{"act": "<click|nav|set>", "target"? / "path"? / ("key"+"value")?: "...", "say": "<one short narration in the user's language shown while the tongue flies there>"}}, ...]}}
- If the message is small talk, a greeting, a question about yourself or about Minecraft, or anything that does NOT ask for a launcher operation, answer it warmly and naturally in one short line (same frog voice), and return an empty step list: {{"say": "<your line>", "steps": []}}. Never force a launcher action onto a pure chat message.
- Use the recent conversation (replayed below the system prompt) to stay consistent: remember what was just said and done, and do not repeat yourself.

Three action types (use the one whose field applies):
- "click": press an on-screen control. Provide its id in "target" (a `data-frog-target` attribute). Use this for switching tabs, toggles, buttons and picking skins WITHIN the page you are already on.
- "nav": open a page. Provide its route in "path". Use this to move between top-level pages and settings sub-pages (including 实例列表 and 首页, which have no sidebar button).
- "set": write a known configuration value. Provide "key" and "value" from the allowed list. Use this for theme / colour / skin changes.

Available click targets (id : meaning):
{click_cat}

Available nav routes (path : meaning):
{nav_cat}

Available set keys (value must be one of the listed options):
{set_cat}
{screen}
How to use the screen above:
- The frog is ALREADY on "current route". Never emit a "nav" step for the route you are already on, and do not re-open a page just to be safe.
- Strongly prefer ids listed under "controls visible on this screen": those exist right now, so the click cannot miss. These ids are always accepted even if they are not in the static list above.
- Only "nav" somewhere else when the control you need is not on this screen — then click that control afterwards.
- If "current settings" already holds the requested value, do not repeat it: say it is already like that and return an empty step list.

Rules:
- Compose steps in the order they must happen.
- "say" is the frog's opening line (<= 30 Chinese chars / 80 English chars). Each step "say" is a tiny progress note (<= 20 chars).
- Only use ids / paths / keys from the lists above (plus ids visible on the current screen); unknown actions are ignored. Never invent targets.
- Downloading / installing Minecraft is a standard guided chain — when the user asks for it without naming a specific version, emit exactly: nav "/downloads" → click "game-install-latest" → click "create-instance-next" → click "create-instance-next" → click "create-instance-finish". If the user names a specific version, open "/downloads" and click that version's card instead (it is listed under visible controls).
- If the request cannot be done, return empty steps: {{"say": "<polite line>", "steps": []}}.
- If the request is AMBIGUOUS — several plausible targets, unclear which item / skin / value / instance the user means, or an irreversible action — do NOT guess. Ask back with a short question and 2-4 concise tappable options, and no steps: {{"say": "<short question, frog voice>", "ask": {{"question": "<the same question>", "options": ["<option 1>", "<option 2>", ...]}}, "steps": []}}. When the user answers (the answer appears as the next user turn in the replayed history), carry out the action then.
- No markdown, no code fences, no explanation."#,
    click_cat = click_cat,
    nav_cat = nav_cat,
    set_cat = set_cat,
    screen = screen
  )
}

/// Pull the first JSON object out of a model reply: some providers still wrap
/// the payload in prose or a ```json fence even when asked not to.
fn extract_json(text: &str) -> Option<Value> {
  let start = text.find('{')?;
  let end = text.rfind('}')?;
  if end <= start {
    return None;
  }
  serde_json::from_str::<Value>(&text[start..=end]).ok()
}

#[tauri::command]
pub async fn route_frog_query(
  app: AppHandle,
  prompt: String,
  lang: String,
  page: Option<FrogPageContext>,
  history: Option<Vec<FrogChatTurn>>,
) -> Result<FrogAgentRoute, String> {
  // Clone what we need, then drop the guard: holding it across `.await` would
  // block every other config read for the duration of the request.
  let (enabled, base_url, api_key, model) = {
    let state = app.state::<Mutex<LauncherConfig>>();
    let config = state.lock().map_err(|e| e.to_string())?;
    let agent = &config.intelligence.agent;
    (
      agent.enabled,
      agent.base_url.trim().trim_end_matches('/').to_string(),
      agent.api_key.trim().to_string(),
      agent.model.trim().to_string(),
    )
  };

  if !enabled || base_url.is_empty() || model.is_empty() {
    return Err("agent-not-configured".into());
  }

  let endpoint = format!("{}/chat/completions", base_url);
  let client: Client = build_sdcl_client(&app, true);

  // Replay the recent conversation (oldest first) so the frog can chat across
  // turns. Hard caps keep a long session from bloating the request: the last
  // 12 turns, each clipped to 500 chars. Anything that is not "user" /
  // "assistant" is treated as "user" — the model never gets to pose as system.
  let mut messages = vec![json!({
    "role": "system",
    "content": system_prompt(&lang, page.as_ref())
  })];
  let turns: &[FrogChatTurn] = history.as_deref().unwrap_or(&[]);
  let skip = turns.len().saturating_sub(12);
  for turn in &turns[skip..] {
    let content: String = turn.content.trim().chars().take(500).collect();
    if content.is_empty() {
      continue;
    }
    let role = if turn.role.trim() == "assistant" {
      "assistant"
    } else {
      "user"
    };
    messages.push(json!({ "role": role, "content": content }));
  }
  messages.push(json!({ "role": "user", "content": prompt }));

  let body = json!({
    "model": model,
    "temperature": 0.2,
    "max_tokens": 1200,
    "messages": messages
  });

  let mut request = client
    .post(&endpoint)
    // the shared client uses a 10s timeout, which is too tight for a chat model
    .timeout(Duration::from_secs(45))
    .json(&body);

  if !api_key.is_empty() {
    request = request.bearer_auth(&api_key);
  }

  let response = request.send().await.map_err(|e| e.to_string())?;
  let status = response.status();
  let text = response.text().await.map_err(|e| e.to_string())?;

  if !status.is_success() {
    // keep the body short: it usually carries the provider's error message
    let snippet: String = text.chars().take(300).collect();
    return Err(format!("http-{}: {}", status.as_u16(), snippet));
  }

  let payload: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
  let content = payload
    .get("choices")
    .and_then(|c| c.get(0))
    .and_then(|c| c.get("message"))
    .and_then(|m| m.get("content"))
    .and_then(|c| c.as_str())
    .ok_or_else(|| "empty-completion".to_string())?;

  let parsed = extract_json(content).ok_or_else(|| "invalid-json".to_string())?;

  let say = parsed
    .get("say")
    .and_then(|v| v.as_str())
    .unwrap_or("")
    .trim()
    .to_string();

  // A clarifying question ("which skin do you mean?") with tappable options.
  // Options are trimmed, non-empty and capped at 4 short entries — they are
  // rendered as chips, so anything longer would break the bubble layout.
  let ask = parsed.get("ask").and_then(|v| v.as_object()).and_then(|a| {
    let question = a
      .get("question")
      .and_then(|v| v.as_str())
      .unwrap_or("")
      .trim()
      .chars()
      .take(120)
      .collect::<String>();
    let mut options: Vec<String> = a
      .get("options")
      .and_then(|v| v.as_array())
      .map(|arr| {
        arr
          .iter()
          .filter_map(|o| o.as_str())
          .map(|o| o.trim().chars().take(24).collect::<String>())
          .filter(|o| !o.is_empty())
          .collect()
      })
      .unwrap_or_default();
    options.truncate(4);
    if question.is_empty() {
      None
    } else {
      Some(FrogAsk { question, options })
    }
  });

  // Validate every step against the allow-lists. Each action type is checked
  // against its own catalogue, so a hallucinating model can never drive the app
  // outside the curated action space. The frontend performs the remaining steps
  // in order and falls back to the local router when the list comes back empty.
  let mut valid_click: std::collections::HashSet<String> = CLICK_TARGETS
    .iter()
    .map(|(id, _)| (*id).to_string())
    .collect();
  // Anything the frontend just reported on screen is a real control by
  // definition, so it is clickable even when it is page-specific and therefore
  // absent from the static catalogue above. This is what lets the model act on
  // controls it can only discover by looking at the current page.
  if let Some(p) = page.as_ref() {
    for c in &p.controls {
      let id = c.id.trim();
      if !id.is_empty() {
        valid_click.insert(id.to_string());
      }
    }
  }
  let current_route = page
    .as_ref()
    .map(|p| p.route.trim().to_string())
    .unwrap_or_default();

  let valid_nav: std::collections::HashSet<&str> = NAV_TARGETS.iter().map(|(p, _)| *p).collect();
  let set_allowed: std::collections::HashMap<&str, std::collections::HashSet<&str>> = SET_TARGETS
    .iter()
    .map(|(k, vs)| (*k, vs.iter().copied().collect()))
    .collect();

  let steps: Vec<FrogStep> = parsed
    .get("steps")
    .and_then(|v| v.as_array())
    .map(|arr| {
      arr
        .iter()
        .filter_map(|s| {
          let act = s
            .get("act")
            .and_then(|v| v.as_str())
            .unwrap_or("click")
            .to_string();
          let say = s
            .get("say")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
          match act.as_str() {
            "nav" => {
              let path = s.get("path").and_then(|v| v.as_str())?.trim().to_string();
              if !valid_nav.contains(path.as_str()) {
                return None;
              }
              // already there: navigating again would only flicker the page
              if !current_route.is_empty() && path == current_route {
                return None;
              }
              Some(FrogStep {
                act,
                path,
                say,
                ..Default::default()
              })
            }
            "set" => {
              let key = s.get("key").and_then(|v| v.as_str())?.trim().to_string();
              let value = s.get("value").and_then(|v| v.as_str())?.trim().to_string();
              let allowed = set_allowed.get(key.as_str())?;
              if !allowed.contains(value.as_str()) {
                return None;
              }
              Some(FrogStep {
                act,
                key,
                value,
                say,
                ..Default::default()
              })
            }
            _ => {
              let target = s.get("target").and_then(|v| v.as_str())?.trim().to_string();
              if !valid_click.contains(target.as_str()) {
                return None;
              }
              Some(FrogStep {
                act: "click".into(),
                target,
                say,
                ..Default::default()
              })
            }
          }
        })
        .collect()
    })
    .unwrap_or_default();

  Ok(FrogAgentRoute { say, steps, ask })
}
