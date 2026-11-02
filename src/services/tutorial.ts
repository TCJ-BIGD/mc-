// 新手教程书籍的数据层。
//
// 书籍内容与代码解耦：每本书的元信息集中在 manifest，正文放在独立 JSON。
// 内置一份随启动器打包（public/books/），作为离线兜底；同时尝试从独立的
// 书籍仓库（sdcl-tutorial-books）拉取最新 manifest——贡献者在该仓库提 PR
// 更新书籍，用户端无需发版即可看到「编写中 · 60%」「有新书」等进度同步。
// 任何网络失败都静默回退：远端 → 本地缓存 → 内置，书架永不白板。

export interface BookMeta {
  id: string;
  title: string;
  /** 书脊颜色 */
  color: string;
  /** 书脊高度（px），制造错落的实体书感 */
  height: number;
  /** available = 已上架可读；writing = 编写中 */
  status: "available" | "writing";
  /** 编写进度 0-100，仅 writing 时有意义 */
  progress?: number;
  /** 内容版本号，用于远端内容的缓存击穿 */
  version?: number;
  /** 最近更新日期（ISO 日期串），用于「有新书」角标 */
  updatedAt?: string;
  author?: string;
}

export interface BookManifest {
  version: number;
  generatedAt?: string;
  books: BookMeta[];
}

/** 一本书的正文（与内置 first-day.json 的结构一致） */
export interface BookContent {
  id: string;
  intro?: string;
  steps?: { h: string; p: string; img?: string; imgCaption?: string }[];
  outro?: string;
}

export type LibrarySource = "remote" | "cache" | "bundled";

/** 独立书籍仓库（内容协作就在这个仓库提 PR） */
export const BOOKS_REPO_URL = "https://github.com/SJMC-Dev/sdcl-tutorial-books";
const REMOTE_BASE =
  "https://raw.githubusercontent.com/SJMC-Dev/sdcl-tutorial-books/main";
const MANIFEST_CACHE_KEY = "sdcl.tutorial.manifest.cache";
const SEEN_KEY = "sdcl.tutorial.seen";

const fetchJson = async <T>(url: string, timeoutMs = 6000): Promise<T> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 拉取书籍目录：远端 manifest 优先（成功后写入本地缓存），
 * 失败时依次回退到上次缓存的 manifest、随启动器打包的内置 manifest。
 */
export const loadLibrary = async (): Promise<{
  manifest: BookManifest;
  source: LibrarySource;
}> => {
  try {
    const remote = await fetchJson<BookManifest>(
      `${REMOTE_BASE}/manifest.json`
    );
    if (remote?.books?.length) {
      try {
        localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(remote));
      } catch {
        /* 存储不可用不影响阅读 */
      }
      return { manifest: remote, source: "remote" };
    }
  } catch {
    /* 离线或仓库未就绪，走回退 */
  }

  try {
    const cached = localStorage.getItem(MANIFEST_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as BookManifest;
      if (parsed?.books?.length) return { manifest: parsed, source: "cache" };
    }
  } catch {
    /* 缓存损坏，当作没有 */
  }

  const bundled = await fetchJson<BookManifest>("/books/manifest.json");
  return { manifest: bundled, source: "bundled" };
};

/**
 * 只读本地就能拿到的最快目录：上次缓存 → 内置。不发任何网络请求，
 * 用于书架的即时首屏渲染（远端结果随后由 loadLibrary 静默覆盖）。
 */
export const loadLocalLibrary = async (): Promise<BookManifest> => {
  try {
    const cached = localStorage.getItem(MANIFEST_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as BookManifest;
      if (parsed?.books?.length) return parsed;
    }
  } catch {
    /* 缓存损坏，当作没有 */
  }
  return fetchJson<BookManifest>("/books/manifest.json");
};

/**
 * 读取一本书的正文：远端优先（带版本号做缓存击穿），失败回退内置版本。
 */
export const loadBookContent = async (book: BookMeta): Promise<BookContent> => {
  const suffix = book.version ? `?v=${book.version}` : "";
  try {
    const remote = await fetchJson<BookContent>(
      `${REMOTE_BASE}/books/${book.id}.json${suffix}`
    );
    if (remote?.id === book.id) return remote;
  } catch {
    /* 回退内置 */
  }
  return fetchJson<BookContent>(`/books/${book.id}.json`);
};

/** 某本书是否比用户上次阅读时更新（用于「有新书」角标） */
export const isBookUpdated = (book: BookMeta, seen: Record<string, string>) =>
  book.status === "available" &&
  !!book.updatedAt &&
  book.updatedAt > (seen[book.id] ?? "");

/** 读取「已读时间线」 */
export const loadSeenBooks = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
  } catch {
    return {};
  }
};

/** 记下某本书读到的时间线（打开书时调用，消掉「有新书」角标） */
export const markBookSeen = (id: string, updatedAt?: string) => {
  if (!updatedAt) return;
  try {
    const seen = loadSeenBooks();
    seen[id] = updatedAt;
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* 存储不可用不影响阅读 */
  }
};
