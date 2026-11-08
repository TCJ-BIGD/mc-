// ---------------------------------------------------------------------------
// The frog agent: turns a sentence a user types into one launcher action.
//
// It is a *deterministic* intent router on purpose. SDCL already ships an MCP
// server (`src-tauri/src/intelligence`) so an external AI can drive the
// launcher; the frog is the in-app front door for the same action space and
// must work with no API key, no network and no latency. Keeping it rule-based
// also means every phrase it accepts is inspectable and testable.
//
// To add an offline capability: append a rule to `runQuery`. To route through
// a model instead, point the mascot at any OpenAI-compatible endpoint in
// Settings → 吉祥物 → AI Agent 接入: `runQueryAsync` sends a live snapshot of the
// current screen and the model answers with an ordered list of UI actions
// (click / type / key / nav / set). The tongue performs them against real DOM
// controls, so the remote model's ceiling is exactly "what a player could do
// with a mouse and keyboard" — it cannot write config behind the UI's back or
// invoke backend commands, but it is no longer limited to a curated catalogue.
// ---------------------------------------------------------------------------
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/utils/env";

export type FrogLang = "zh-Hans" | "zh-Hant" | "en";

/** pick one string per language */
interface Tri {
  zh: string;
  hant?: string;
  en: string;
}
const pick = (lang: FrogLang, t: Tri): string =>
  lang === "en" ? t.en : lang === "zh-Hant" ? (t.hant ?? t.zh) : t.zh;

export interface AgentContext {
  lang: FrogLang;
  push: (path: string) => void;
  update: (path: string, value: any) => void;
  hop: () => void;
}

/**
 * One hop in a guided, multi-step click the frog performs on the user's behalf.
 * The tongue flies to the live DOM node carrying `data-frog-target`, presses it,
 * then waits for the UI to settle before the next hop — so "switch to dark mode"
 * becomes Settings → Appearance → Dark, all visible to the user. Coordinates are
 * read from the element at fire time (getBoundingClientRect), so shrinking the
 * window mid-run never breaks the aim.
 */
export interface FrogStep {
  /**
   * "click" | "nav" | "set" | "type" | "key" — defaults to "click" for
   * backward compatibility. `type` fills a text control, `key` presses a
   * single key on it; together they let the remote model do everything a
   * human could with a mouse and keyboard.
   */
  act?: "click" | "nav" | "set" | "type" | "key";
  /** the `data-frog-target` id of the control (act == "click" | "type" | "key") */
  target?: string;
  /** route to open (act == "nav") */
  path?: string;
  /** config key to write (act == "set") */
  key?: string;
  /**
   * act == "set": the enumerated config value.
   * act == "type": the text to type into the control.
   * act == "key":  the key to press, e.g. "Enter" / "Escape" / "ArrowDown".
   */
  value?: string;
  /** narration shown while the tongue is heading there */
  say?: string;
}

/** What a control accepts, so the model knows whether to click or to type. */
export type FrogControlKind =
  | "button"
  | "switch"
  | "tab"
  | "link"
  | "option"
  | "input"
  | "select"
  | "other";

/** A control the user can actually see and press right now. */
export interface FrogPageControl {
  /** the `data-frog-target` id carried by the live DOM node */
  id: string;
  /** the text the user reads on it, so the model can tell what it does */
  label: string;
  /** how the control is operated; "button" when unknown */
  kind?: FrogControlKind;
  /** hints at an irreversible action — the model should confirm before pressing */
  destructive?: boolean;
}

/**
 * A live snapshot of the screen the frog is looking at. Sent with every remote
 * query so the model plans against reality instead of a static catalogue: it
 * knows which page is open, which controls are on it, and what the current
 * settings already are — so it stops re-navigating to the page you are already
 * on, and stops "clicking" buttons that this page does not have.
 */
export interface FrogPageContext {
  /** current route, e.g. "/settings/appearance" */
  route: string;
  /** visible `data-frog-target` controls of the current screen */
  controls: FrogPageControl[];
  /** current value of the settings the frog is allowed to change */
  state?: Record<string, string>;
}

/**
 * Ids the frontend minted for the current screen, mapped to the live node. A
 * model reply only carries strings, so auto-discovered controls are handed out
 * as `auto:N` and resolved back to their element here when the tongue fires.
 */
const autoRegistry = new Map<string, HTMLElement>();

/** Resolve a reply's target id: a minted auto id, or a real `data-frog-target`. */
export const resolveFrogTarget = (id: string): HTMLElement | null => {
  const auto = autoRegistry.get(id);
  if (auto && auto.isConnected) return auto;
  return document.querySelector<HTMLElement>(
    `[data-frog-target="${id.replace(/"/g, '\\"')}"]`
  );
};

/** Controls that can be operated without a hand-placed hook. This is the whole
 *  point of the "live screen" snapshot: the remote model should see (and be
 *  able to operate) *everything a human can* on the current page — buttons,
 *  switches, tabs, links, cards, but also text inputs, textareas, native
 *  selects and contenteditable boxes. Inputs matter most: without them the
 *  frog could never search, name an instance, paste a server URL or fill a
 *  form, no matter how smart the model is. */
const AUTO_SELECTOR = [
  '[role="switch"]',
  'input[type="checkbox"]',
  '[role="checkbox"]',
  "button",
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="combobox"]',
  '[role="option"]',
  "[contenteditable='true']",
  "input:not([type='checkbox']):not([type='radio']):not([type='hidden']):not([type='submit']):not([type='button']):not([type='file']):not([type='range']):not([type='color'])",
  "textarea",
  "select",
  "a[href]",
  "[data-frog-clickable]",
  "[data-frog-input]",
].join(", ");

/** Labels that hint at destructive / sign-out actions. These controls stay
 *  *visible* to the model (a human can press them too), but are tagged so the
 *  system prompt can require an explicit confirmation first. Note that most
 *  destructive flows in the launcher already open a confirmation dialog, so
 *  clicking the button alone never deletes anything by itself. */
const DESTRUCTIVE_LABEL =
  /删除|卸载|清除|清空|重置|格式化|注销|登出|退出登录|移除|delete|uninstall|remove|reset|format|wipe|logout|signout/i;

/** The frog's own chat panel — it must never aim its tongue at itself. */
const isOwnUi = (el: HTMLElement) =>
  Boolean(el.closest("[data-frog-agent-ui]"));

/** A human-readable name for a bare control. Inputs rarely carry visible text
 *  of their own, so their placeholder / aria-label / associated <label> is the
 *  best description — without it the model cannot tell a search box from a
 *  server-URL field. */
const labelOf = (el: HTMLElement): string => {
  const hook = el.getAttribute("data-frog-label");
  if (hook) return hook.trim().slice(0, 48);
  for (const attr of ["aria-label", "placeholder", "title"]) {
    const v = el.getAttribute(attr);
    if (v?.trim()) return v.trim().slice(0, 48);
  }
  // native <label for> / wrapping <label>
  const labelled = (el as HTMLInputElement).labels?.[0]?.innerText?.trim();
  if (labelled) return labelled.slice(0, 48);
  let node: HTMLElement | null = el;
  for (let depth = 0; node && depth < 5; depth++) {
    const text = (node.innerText || "").replace(/\s+/g, " ").trim();
    if (text.length >= 2) return text.slice(0, 48);
    node = node.parentElement;
  }
  return "";
};

/** Classify a control so the model knows whether to click it or type into it. */
const kindOf = (el: HTMLElement): FrogControlKind => {
  const role = el.getAttribute("role");
  const tag = el.tagName;
  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable ||
    el.hasAttribute("data-frog-input")
  ) {
    const type = (el as HTMLInputElement).type;
    if (type === "checkbox" || type === "radio" || role === "switch") {
      return "switch";
    }
    return tag === "SELECT" || role === "combobox" ? "select" : "input";
  }
  if (role === "combobox") return "select";
  if (role === "switch" || role === "checkbox") return "switch";
  if (role === "tab") return "tab";
  if (tag === "A" || role === "link") return "link";
  if (role === "option") return "option";
  if (
    tag === "BUTTON" ||
    role === "button" ||
    role === "menuitem" ||
    el.hasAttribute("data-frog-clickable")
  ) {
    return "button";
  }
  return "other";
};

/**
 * Read the current screen off the DOM, ahead of a remote query:
 *   1. every visible `data-frog-target` control (hand-placed hooks);
 *   2. every visible switch / checkbox that has no hook, minted as `auto:N`,
 *      so plain settings toggles are operable without editing each page.
 * Called right before the model is asked, so a reply is based on the screen the
 * user is actually looking at.
 */
export const collectPageContext = (
  route: string,
  state?: Record<string, string>
): FrogPageContext => {
  const controls: FrogPageControl[] = [];
  const seen = new Set<string>();

  if (typeof document === "undefined") return { route, controls, state };

  autoRegistry.clear();

  const visible = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    if (Number(cs.opacity) === 0) return false;
    return el.getClientRects().length > 0;
  };

  document.querySelectorAll<HTMLElement>("[data-frog-target]").forEach((el) => {
    const id = el.getAttribute("data-frog-target")?.trim();
    if (!id || seen.has(id)) return;
    if (!visible(el)) return;

    const label = (
      el.getAttribute("data-frog-label") ??
      el.getAttribute("aria-label") ??
      el.getAttribute("placeholder") ??
      el.innerText ??
      el.textContent ??
      ""
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 48);

    seen.add(id);
    controls.push({
      id,
      label,
      kind: kindOf(el),
      destructive: DESTRUCTIVE_LABEL.test(label),
    });
  });

  // `label` + `input` + `[role=switch]` can all describe the *same* switch, so
  // dedupe by the visible wrapper and cap the list to keep the prompt small.
  // Everything else — including text inputs — is collected as itself: the
  // tongue has to aim at the real input node for `type` to land.
  const autoHosts = new Set<HTMLElement>();
  let n = 0;
  document.querySelectorAll<HTMLElement>(AUTO_SELECTOR).forEach((el) => {
    if (n >= 120) return;
    // already reachable through a hook above — do not list it twice
    if (el.closest("[data-frog-target]")) return;
    if (isOwnUi(el)) return;
    if (
      el.hasAttribute("disabled") ||
      el.getAttribute("aria-disabled") === "true" ||
      (el as HTMLInputElement).readOnly === true
    )
      return;

    const kind = kindOf(el);
    const isSwitchLike = kind === "switch";
    const host = isSwitchLike
      ? (el.closest<HTMLElement>('label, [role="switch"], [role="checkbox"]') ??
        el)
      : el;
    if (autoHosts.has(host)) return;
    const probe = visible(host) ? host : visible(el) ? el : null;
    if (!probe) return;

    let label = labelOf(probe);
    if (!label) {
      // An unlabelled input is still operable — give the model a generic name
      // rather than dropping it, otherwise search/name fields would vanish.
      if (kind === "input" || kind === "select") {
        const type =
          (probe as HTMLInputElement).type || probe.tagName.toLowerCase();
        label = `${kind === "select" ? "下拉框" : "输入框"} (${type})`;
      } else {
        return;
      }
    }
    autoHosts.add(host);
    const id = `auto:${n++}`;
    autoRegistry.set(id, probe);
    controls.push({
      id,
      label,
      kind,
      destructive: DESTRUCTIVE_LABEL.test(label),
    });
  });

  return { route, controls, state };
};

export interface AgentReply {
  /** the frog's line in the bubble */
  say: string;
  /** optional small "what I just did" line, rendered muted */
  done?: string;
  /** executed the instant the tongue reaches its target */
  run?: () => void;
  /**
   * `data-frog-target` ids the tongue should press, best candidate first.
   * The mascot resolves these against the live DOM, so a reply never hard-codes
   * a screen position — it stays correct whatever the layout does.
   */
  targets?: string[];
  /**
   * A guided click sequence. When present, the mascot performs each hop in
   * order (fly → click → wait for the next control to appear) instead of a
   * single leap. If any hop's target is missing it aborts and falls back to
   * `run`. A reply should not set both `steps` and a single `targets`.
   */
  steps?: FrogStep[];
  /**
   * A clarifying question for an ambiguous request. The chat renders the
   * options as tappable chips; the user's pick is sent back as the next turn,
   * where the model finally emits the real steps.
   */
  ask?: { question: string; options: string[] };
  /** the phrase is not understood */
  miss?: boolean;
  /** skip the tongue animation (used by jokes that are not an "action") */
  quiet?: boolean;
}

/**
 * Which on-screen control represents a route. The tongue flies to that button
 * and presses it, so the action visibly comes from the frog rather than
 * teleporting the user.
 */
const targetForPath = (path: string): string[] => {
  if (path.startsWith("/settings")) return ["settings"];
  if (path.startsWith("/downloads")) return ["downloads"];
  if (path.startsWith("/accounts/instances")) return ["accounts", "instances"];
  if (path.startsWith("/discover")) return ["discover"];
  if (path.startsWith("/accounts")) return ["accounts"];
  if (path.startsWith("/tutorial")) return ["tutorial"];
  return [];
};

// --- copy -------------------------------------------------------------------

export const UI_COPY = {
  title: { zh: "青蛙助手", en: "Frog agent" } as Tri,
  greeting: {
    zh: "呱！想让我做什么？让我干活，或者随便聊聊都行～",
    hant: "呱！想讓我做什麼？讓我幹活，或者隨便聊聊都行～",
    en: "Ribbit! Tell me what to do — or just chat with me.",
  } as Tri,
  placeholder: {
    zh: "比如：帮我打开设置",
    en: "e.g. open the settings",
  } as Tri,
  send: { zh: "发送", en: "Send" } as Tri,
  thinking: { zh: "呱…", en: "ribbit…" } as Tri,
  close: { zh: "关闭", en: "Close" } as Tri,
  suggestions: {
    zh: ["打开设置", "换成绿色的我", "切换到深色模式"],
    hant: ["開啟設定", "換成綠色的我", "切換到深色模式"],
    en: ["Open settings", "Make me green", "Switch to dark mode"],
  },
};

export const uiText = (lang: FrogLang, key: keyof typeof UI_COPY): any =>
  pick(lang, UI_COPY[key] as Tri);

// --- normalisation ----------------------------------------------------------

/** lowercase, strip spaces & punctuation so "帮我 打开设置！" == "帮我打开设置" */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s\u3000,，。.!！?？~～、:：;；"'“”‘’()（）[\]【】]/g, "");

// --- tables -----------------------------------------------------------------

const SETTINGS_PAGES: { keys: string[]; path: string; name: Tri }[] = [
  {
    keys: ["外观", "皮肤", "主题", "壁纸", "appearance", "theme", "skin"],
    path: "/settings/appearance",
    name: { zh: "外观设置", en: "Appearance" },
  },
  {
    keys: ["下载设置", "下载", "download"],
    path: "/settings/download",
    name: { zh: "下载设置", en: "Download settings" },
  },
  {
    keys: ["java", "运行时"],
    path: "/settings/java",
    name: { zh: "Java 设置", en: "Java settings" },
  },
  {
    keys: ["全局游戏", "游戏设置", "gamesetting"],
    path: "/settings/global-game",
    name: { zh: "全局游戏设置", en: "Global game settings" },
  },
  {
    keys: [
      "吉祥物",
      "青蛙",
      "方块",
      "mascot",
      "agent",
      "智能",
      "ai",
      "mcp",
      "助手",
    ],
    path: "/settings/mascot",
    name: { zh: "吉祥物设置", en: "Mascot settings" },
  },
  {
    keys: ["扩展", "插件", "extension"],
    path: "/settings/extension",
    name: { zh: "扩展设置", en: "Extension settings" },
  },
  {
    keys: ["关于", "版本", "about"],
    path: "/settings/about",
    name: { zh: "关于页", en: "About" },
  },
  {
    keys: ["工具箱", "工具", "toolbox", "wiki", "我的世界工具", "网站"],
    path: "/toolbox",
    name: { zh: "工具箱", en: "Toolbox" },
  },
  {
    keys: ["通用", "常规", "基础", "general"],
    path: "/settings/general",
    name: { zh: "通用设置", en: "General settings" },
  },
];

const PLACES: { keys: string[]; path: string; name: Tri }[] = [
  {
    keys: ["实例", "存档", "世界", "instance"],
    path: "/accounts/instances",
    name: { zh: "实例管理", en: "instances" },
  },
  {
    keys: ["下载", "download"],
    path: "/downloads",
    name: { zh: "下载页", en: "downloads" },
  },
  {
    keys: ["发现", "资源", "模组", "光影", "mod", "discover"],
    path: "/discover",
    name: { zh: "发现页", en: "discover" },
  },
  {
    keys: ["账户", "账号", "登录", "account", "login"],
    path: "/accounts",
    name: { zh: "账户页", en: "accounts" },
  },
  {
    keys: ["新手教程", "教程", "新手", "入门", "怎么玩", "tutorial", "guide"],
    path: "/tutorial",
    name: { zh: "新手教程", en: "Tutorial" },
  },
];

const FROG_SKIN_WORDS: [string[], string, Tri][] = [
  [["绿", "green"], "green", { zh: "青草绿", en: "green" }],
  [["蓝", "blue"], "blue", { zh: "湖蓝", en: "blue" }],
  [["薄荷", "青", "mint", "teal"], "mint", { zh: "薄荷", en: "mint" }],
  [
    ["沙漠", "沙", "黄", "desert", "yellow"],
    "desert",
    { zh: "沙漠黄", en: "desert" },
  ],
  [["岩浆", "火", "红", "lava", "red"], "lava", { zh: "岩浆红", en: "lava" }],
  [
    ["草绿", "黄绿", "青柠", "lime", "池塘", "pond"],
    "temperate",
    { zh: "青柠", en: "temperate" },
  ],
  [
    ["默认", "原色", "original", "default"],
    "temperate",
    { zh: "青柠", en: "temperate" },
  ],
];

const BLOCK_SKIN_WORDS: [string[], string, Tri][] = [
  [["草", "grass"], "grass", { zh: "草方块", en: "grass block" }],
  [["泥土", "土", "dirt"], "dirt", { zh: "泥土", en: "dirt" }],
  [["石头", "石", "stone"], "stone", { zh: "石头", en: "stone" }],
  [["沙", "sand"], "sand", { zh: "沙子", en: "sand" }],
  [
    ["地狱", "下界", "nether"],
    "netherrack",
    { zh: "地狱岩", en: "netherrack" },
  ],
  [["薄荷", "mint"], "mint", { zh: "薄荷块", en: "mint block" }],
];

const THEME_COLORS: [string[], string, Tri][] = [
  [["红", "red"], "red", { zh: "红", en: "red" }],
  [["橙", "orange"], "orange", { zh: "橙", en: "orange" }],
  [["黄", "yellow"], "yellow", { zh: "黄", en: "yellow" }],
  [["绿", "green"], "green", { zh: "绿", en: "green" }],
  [["青", "teal"], "teal", { zh: "青", en: "teal" }],
  [["蓝", "blue"], "blue", { zh: "蓝", en: "blue" }],
  [["紫", "purple"], "purple", { zh: "紫", en: "purple" }],
  [["粉", "pink"], "pink", { zh: "粉", en: "pink" }],
  [["灰", "gray", "grey"], "gray", { zh: "灰", en: "gray" }],
];

const KEY_COLOR_NAMES = [
  "红",
  "橙",
  "黄",
  "绿",
  "青",
  "蓝",
  "紫",
  "粉",
  "灰",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
  "gray",
  "grey",
];

/** first entry of `table` whose keyword appears in `q` */
const match = <T>(q: string, table: [string[], T, Tri][]): [T, Tri] | null => {
  for (const [keys, value, name] of table) {
    if (keys.some((k) => q.includes(k))) return [value, name];
  }
  return null;
};

const hasAny = (q: string, ...keys: string[]) =>
  keys.some((k) => q.includes(k));

// --- the router -------------------------------------------------------------

export const runQuery = (raw: string, ctx: AgentContext): AgentReply => {
  const q = norm(raw);
  const L = ctx.lang;

  if (!q) {
    return {
      say: pick(L, {
        zh: "呱？你什么都没说呀。",
        en: "Ribbit? You said nothing.",
      }),
      miss: true,
    };
  }

  // --- chit-chat that must win over keyword rules -------------------------
  if (hasAny(q, "你好", "您好", "在吗", "嗨", "hi", "hello", "hey")) {
    return {
      say: pick(L, {
        zh: "呱！我在的，随时吩咐～",
        en: "Ribbit! I'm right here.",
      }),
    };
  }
  if (hasAny(q, "谢谢", "感谢", "多谢", "thanks", "thankyou", "thx")) {
    return {
      say: pick(L, {
        zh: "呱～不用谢，替你跑腿是我的本分。",
        en: "Ribbit~ happy to help.",
      }),
    };
  }
  if (hasAny(q, "你是谁", "你是什么", "你的名字", "whoareyou", "whatareyou")) {
    return {
      say: pick(L, {
        zh: "呱！我是 SDCL 的青蛙助手——会跑腿、会操作启动器，也乐意陪你聊两句。",
        hant: "呱！我是 SDCL 的青蛙助手——會跑腿、會操作啟動器，也樂意陪你聊兩句。",
        en: "Ribbit! I'm SDCL's frog agent — I run errands around the launcher, and I chat on the side.",
      }),
    };
  }
  if (hasAny(q, "再见", "拜拜", "晚安", "bye", "goodnight", "seeyou")) {
    return {
      say: pick(L, {
        zh: "呱～下次找我，直接喊一声就行。",
        hant: "呱～下次找我，直接喊一聲就行。",
        en: "Ribbit~ just call me when you need me.",
      }),
    };
  }
  if (
    hasAny(
      q,
      "你能做什么",
      "会什么",
      "能干什么",
      "功能",
      "帮助",
      "help",
      "whatcanyoudo"
    )
  ) {
    return {
      say: pick(L, {
        zh: "我能帮你：打开各个页面（设置/实例/下载/发现/账户）、换我和方块的皮肤、切换深浅色与主题色。说一句就行～",
        hant: "我能幫你：開啟各頁面（設定/實例/下載/發現/帳戶）、換我和方塊的皮膚、切換深淺色與主題色。說一句就行～",
        en: "I can open any page (settings, instances, downloads, discover, accounts), reskin me or the block, and switch dark mode or the accent colour.",
      }),
    };
  }
  if (hasAny(q, "跳", "蹦", "hop", "jump")) {
    return {
      say: pick(L, { zh: "呱！看我的～", en: "Ribbit! Watch this~" }),
      run: () => ctx.hop(),
      quiet: true,
    };
  }

  // --- appearance: the tongue effect itself ------------------------------
  // Mirrors Settings → 吉祥物 → 舌头效果, so the mascot can turn off its own
  // signature move without the user hunting through the settings page.
  if (hasAny(q, "舌头", "吐舌", "tongue")) {
    const off = hasAny(
      q,
      "关",
      "不要",
      "别",
      "取消",
      "隐藏",
      "off",
      "disable",
      "hide"
    );
    return {
      say: off
        ? pick(L, {
            zh: "呱！那以后干活我就不伸舌头了。",
            hant: "呱！那以後幹活我就不伸舌頭了。",
            en: "Ribbit! No more tongue while I work.",
          })
        : pick(L, {
            zh: "呱！舌头效果打开啦，看我伸～",
            hant: "呱！舌頭效果打開啦，看我伸～",
            en: "Ribbit! Tongue effect is back on.",
          }),
      done: `appearance.mascot.tongueEnabled = ${!off}`,
      run: () => ctx.update("appearance.mascot.tongueEnabled", !off),
    };
  }

  // --- appearance: accent colour ----------------------------------------
  // Kept *before* the skin rules on purpose: colour words such as "红" are also
  // frog-skin keywords, so a sentence like "把主题色换成红色" would otherwise
  // reskin the frog. An explicit accent request always wins over a bare colour.
  if (hasAny(q, "主题色", "强调色", "accentcolor", "themecolor")) {
    const hit = match(q, THEME_COLORS);
    if (hit) {
      const [id, name] = hit;
      return {
        say: pick(L, {
          zh: `呱！主色换成${name.zh}色了。`,
          hant: `呱！主色換成${name.zh}色了。`,
          en: `Ribbit! Accent colour is now ${name.en}.`,
        }),
        done: `appearance.theme.primaryColor = ${id}`,
        run: () => ctx.update("appearance.theme.primaryColor", id),
      };
    }
    return {
      say: pick(L, {
        zh: `呱…想换哪个颜色？`,
        en: `Which colour?`,
      }),
      ask: {
        question: pick(L, {
          zh: "想换哪个颜色？",
          en: "Which colour?",
        }),
        options: KEY_COLOR_NAMES.slice(0, 9),
      },
    };
  }

  // --- appearance: skins --------------------------------------------------
  const wantsFrog = hasAny(q, "青蛙", "蛙", "我", "frog", "mascot");
  const wantsBlock = hasAny(q, "方块", "草", "地形", "block");
  const frogHit = match(q, FROG_SKIN_WORDS);
  const blockHit = match(q, BLOCK_SKIN_WORDS);

  if (blockHit && (wantsBlock || !wantsFrog)) {
    const [id, name] = blockHit;
    return {
      say: pick(L, {
        zh: `呱！方块换成「${name.zh}」啦～`,
        hant: `呱！方塊換成「${name.zh}」啦～`,
        en: `Ribbit! The block is now ${name.en}.`,
      }),
      done: `appearance.mascot.blockSkin = ${id}`,
      run: () => ctx.update("appearance.mascot.blockSkin", id),
    };
  }
  if (frogHit) {
    const [id, name] = frogHit;
    return {
      say: pick(L, {
        zh: `呱！我换上「${name.zh}」的新衣服了，好看吗？`,
        hant: `呱！我換上「${name.zh}」的新衣服了，好看嗎？`,
        en: `Ribbit! I'm wearing ${name.en} now. How do I look?`,
      }),
      done: `appearance.mascot.frogSkin = ${id}`,
      run: () => ctx.update("appearance.mascot.frogSkin", id),
    };
  }

  // --- appearance: colour mode -------------------------------------------
  // Guided click-through: Settings → Appearance → the colour-mode segment.
  // `run` is the fallback when any of those controls cannot be found, so the
  // action still lands even if a future layout refactor moves things around.
  const colorModeSteps = (mode: "dark" | "light" | "system"): FrogStep[] => [
    {
      target: "settings",
      say: pick(L, { zh: "先点开「设置」", en: "Opening Settings" }),
    },
    {
      target: "appearance",
      say: pick(L, { zh: "再进「外观」", en: "Then Appearance" }),
    },
    {
      target: mode,
      say:
        mode === "dark"
          ? pick(L, { zh: "最后点「深色」", en: "Finally Dark" })
          : mode === "light"
            ? pick(L, { zh: "最后点「浅色」", en: "Finally Light" })
            : pick(L, { zh: "最后点「跟随系统」", en: "Finally System" }),
    },
  ];

  if (hasAny(q, "深色", "暗色", "夜间", "darkmode", "dark")) {
    return {
      say: pick(L, {
        zh: "呱！这就把界面切成深色，跟我来～",
        en: "Ribbit! Let me flip the UI to dark mode for you.",
      }),
      steps: colorModeSteps("dark"),
      run: () => ctx.update("appearance.theme.colorMode", "dark"),
    };
  }
  if (hasAny(q, "浅色", "亮色", "白天", "lightmode", "light")) {
    return {
      say: pick(L, {
        zh: "呱！这就把界面切成浅色，跟我来～",
        en: "Ribbit! Let me flip the UI to light mode for you.",
      }),
      steps: colorModeSteps("light"),
      run: () => ctx.update("appearance.theme.colorMode", "light"),
    };
  }
  if (hasAny(q, "跟随系统", "系统主题", "system")) {
    return {
      say: pick(L, {
        zh: "呱！这就改成跟随系统，跟我来～",
        en: "Ribbit! Let me set it to follow the system theme.",
      }),
      steps: colorModeSteps("system"),
      run: () => ctx.update("appearance.theme.colorMode", "system"),
    };
  }

  // --- settings sub-pages ------------------------------------------------
  if (hasAny(q, "设置", "设定", "setting", "preference")) {
    for (const page of SETTINGS_PAGES) {
      if (page.keys.some((k) => q.includes(k))) {
        return {
          say: pick(L, {
            zh: `呱！${page.name.zh}，走～`,
            hant: `呱！${page.name.zh}，走～`,
            en: `Ribbit! Opening ${page.name.en}.`,
          }),
          done: page.path,
          targets: targetForPath(page.path),
          run: () => ctx.push(page.path),
        };
      }
    }
    return {
      say: pick(L, {
        zh: "呱！设置这就打开。",
        en: "Ribbit! Opening settings.",
      }),
      done: "/settings",
      targets: ["settings"],
      run: () => ctx.push("/settings"),
    };
  }

  // --- launch ------------------------------------------------------------
  if (hasAny(q, "启动游戏", "开始游戏", "进游戏", "开游戏", "launch", "play")) {
    return {
      say: pick(L, {
        zh: "呱！带你去实例列表挑一个，点「启动」就行。",
        en: "Ribbit! Here are your instances — hit Launch.",
      }),
      done: "/accounts/instances",
      targets: targetForPath("/accounts/instances"),
      run: () => ctx.push("/accounts/instances"),
    };
  }

  // --- download & install a game (direct, no wizard) ----------------------
  // The downloads page now installs immediately: clicking "install latest"
  // on the version browser creates an instance with default settings, so the
  // frog only needs to navigate there and hit that one button.
  if (
    (hasAny(q, "下载", "安装", "装个", "下个", "install", "download") &&
      hasAny(
        q,
        "mc",
        "minecraft",
        "我的世界",
        "游戏",
        "游戏",
        "实例",
        "版本"
      )) ||
    hasAny(q, "装游戏", "下游戏")
  ) {
    return {
      say: pick(L, {
        zh: "呱！这就帮你装最新的 Minecraft～",
        hant: "呱！這就幫你裝最新的 Minecraft～",
        en: "Ribbit! Let me install the latest Minecraft for you.",
      }),
      steps: [
        {
          act: "nav",
          path: "/downloads",
          say: pick(L, { zh: "先去「下载」页", en: "Opening Downloads" }),
        },
        {
          act: "click",
          target: "game-install-latest",
          say: pick(L, {
            zh: "点「安装最新版」，直接开装！",
            en: "Install latest",
          }),
        },
      ],
      done: "/downloads",
    };
  }

  // --- plain navigation --------------------------------------------------
  for (const place of PLACES) {
    if (place.keys.some((k) => q.includes(k))) {
      return {
        say: pick(L, {
          zh: `呱！${place.name.zh}到啦。`,
          hant: `呱！${place.name.zh}到啦。`,
          en: `Ribbit! Here's ${place.name.en}.`,
        }),
        done: place.path,
        targets: targetForPath(place.path),
        run: () => ctx.push(place.path),
      };
    }
  }

  // --- open something generic -------------------------------------------
  if (hasAny(q, "打开", "去", "跳转", "open", "go")) {
    return {
      say: pick(L, {
        zh: "呱…要去哪儿？",
        en: "Where to?",
      }),
      ask: {
        question: pick(L, {
          zh: "要去哪儿？",
          en: "Where to?",
        }),
        options: pick(L, {
          zh: "设置、实例、下载、发现、账户",
          en: "Settings, Instances, Downloads, Discover, Accounts",
        }).split("、"),
      },
    };
  }

  return {
    say: pick(L, {
      zh: "呱…这句我没听懂。试试「打开设置」「换成绿色的我」「深色模式」。",
      hant: "呱…這句我沒聽懂。試試「開啟設定」「換成綠色的我」「深色模式」。",
      en: 'Ribbit… I did not get that. Try "open settings", "make me green", "dark mode".',
    }),
    miss: true,
  };
};

// ---------------------------------------------------------------------------
// Optional remote routing.
//
// When the user configures an external chat API (Settings → 吉祥物 → AI Agent
// 接入), the sentence plus a live snapshot of the current screen is sent to the
// Rust command `route_frog_query`. The model answers with an ordered list of UI
// actions (click / type / key / nav / set) that the tongue performs against real
// DOM controls — so its ceiling is exactly what a player could do, while the
// backend still validates every step. Any failure (off, unreachable, slow, bad
// JSON) silently degrades to the local router: the frog never needs the network
// to stay useful.
// ---------------------------------------------------------------------------

export interface FrogAgentApi {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** One replayed turn of the recent conversation, so the remote model can chat
 *  across turns instead of answering every bubble from scratch. */
export interface FrogHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Same contract as `runQuery`, but asks the configured remote model first.
 * Every failure path (disabled, no key, offline, 4xx/5xx, bad JSON) silently
 * degrades to the local router — the frog keeps working.
 *
 * `history` is the recent conversation (oldest first, already excluding the
 * scripted greeting). When the model answers with words but no steps — a pure
 * chat message — its line is shown as-is: the frog is an agent first, but it
 * can hold a normal conversation. Only when the local router confidently knows
 * a concrete action for the phrase does that action win, so an offline-capable
 * operation never degrades into small talk.
 */
export const runQueryAsync = async (
  raw: string,
  ctx: AgentContext,
  api?: FrogAgentApi,
  page?: FrogPageContext,
  history: FrogHistoryTurn[] = []
): Promise<AgentReply> => {
  const local = () => runQuery(raw, ctx);

  if (!api?.enabled || !api.baseUrl.trim() || !api.model.trim() || !isTauri()) {
    return local();
  }

  try {
    const route = await invoke<{
      say: string;
      steps: {
        act?: string;
        target?: string;
        path?: string;
        key?: string;
        value?: string;
        say?: string;
      }[];
      ask?: { question?: string; options?: string[] };
    }>("route_frog_query", {
      prompt: raw,
      lang: ctx.lang,
      // What the frog can see right now. The backend folds this into the system
      // prompt and also trusts these ids for `click`, so a control that exists
      // on the current page is reachable even if it is not in the static list.
      page: page ?? null,
      // Recent conversation for multi-turn chat; capped again on the Rust side.
      history: history.slice(-12),
    });

    // The model orchestrated a real action sequence. Play it out step by step so
    // the user watches the tongue walk the UI (each coordinate is read live off
    // the DOM, so a resized window never breaks the aim).
    const steps: FrogStep[] = (route.steps ?? [])
      .map((s) => ({
        act: (s.act as FrogStep["act"]) ?? "click",
        target: s.target,
        path: s.path,
        key: s.key,
        value: s.value,
        say: s.say,
      }))
      .filter(
        (s) =>
          s.act === "nav" ||
          s.act === "set" ||
          s.act === "type" ||
          s.act === "key" ||
          Boolean(s.target)
      );

    // The model asked a clarifying question instead of acting: surface it (with
    // its tappable options) before any local fallback, so ambiguity becomes a
    // question rather than a wrong click.
    const ask =
      route.ask?.question && route.ask.question.trim()
        ? {
            question: route.ask.question.trim(),
            options: (route.ask.options ?? [])
              .map((o) => (o ?? "").trim())
              .filter(Boolean)
              .slice(0, 4),
          }
        : undefined;
    if (steps.length === 0 && ask) {
      return { say: route.say || ask.question, ask };
    }

    if (steps.length > 0) {
      return {
        say:
          route.say ||
          pick(ctx.lang, {
            zh: "呱！我来帮你点～",
            en: "Ribbit! Let me click that for you~",
          }),
        steps,
      };
    }

    // The model spoke but proposed no action: a conversational turn (or a
    // request it judged undoable). Show its words — unless the local router
    // has a *concrete action* for this phrase, which always wins because
    // agent work, not chatting, is the frog's day job.
    const fallback = local();
    const localHasAction = Boolean(
      fallback.run || fallback.targets?.length || fallback.steps?.length
    );
    if (route.say && !localHasAction) {
      return { say: route.say };
    }
    return fallback;
  } catch {
    return local();
  }
};
