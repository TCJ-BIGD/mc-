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
  /** 卡片主色（封面占位与角标） */
  color: string;
  /** 旧书架的脊高，图册不再使用，保留以兼容旧 manifest */
  height?: number;
  /** 封面缩略图（一般取正文第一张图），缺省时用纯色占位 */
  cover?: string;
  /** 正文图片数量，列表直接显示「N 张图」，避免为计数去拉正文 */
  shots?: number;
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

/** 插图上的红色圈注：x/y 是圈心，w/h 是圈大小，单位都是图片宽/高的百分比 */
export interface BookMark {
  n: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 与圈注编号一一对应的附注 */
export interface BookNote {
  n: number;
  text: string;
}

export interface BookStep {
  h: string;
  p: string;
  img?: string;
  imgCaption?: string;
  marks?: BookMark[];
  notes?: BookNote[];
}

/** 一本书的正文（与内置 first-day.json 的结构一致） */
export interface BookContent {
  id: string;
  /** 内容版本号；远端比内置新时，打开后的后台检查会用远端替换 */
  version?: number;
  intro?: string;
  steps?: BookStep[];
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
 * 远端仓库的 manifest 往往落后于启动器内置书库（新书随版本打包，但仓库
 * 还没合入 PR）。用内置 manifest 补齐远端/缓存里缺的 id，保证《如何使用
 * SDCL》这类内置书在任何网络状态下都出现在书架上。
 */
const mergeWithBundled = async (
  manifest: BookManifest
): Promise<BookManifest> => {
  try {
    const bundled = await fetchJson<BookManifest>("/books/manifest.json");
    const ids = new Set(manifest.books.map((b) => b.id));
    const extra = (bundled.books ?? []).filter((b) => !ids.has(b.id));
    if (!extra.length) return manifest;
    return { ...manifest, books: [...manifest.books, ...extra] };
  } catch {
    /* 内置 manifest 读不到就原样返回 */
    return manifest;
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
      const manifest = await mergeWithBundled(remote);
      try {
        localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify(manifest));
      } catch {
        /* 存储不可用不影响阅读 */
      }
      return { manifest, source: "remote" };
    }
  } catch {
    /* 离线或仓库未就绪，走回退 */
  }

  try {
    const cached = localStorage.getItem(MANIFEST_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as BookManifest;
      if (parsed?.books?.length)
        return {
          manifest: await mergeWithBundled(parsed),
          source: "cache",
        };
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
      if (parsed?.books?.length) return mergeWithBundled(parsed);
    }
  } catch {
    /* 缓存损坏，当作没有 */
  }
  return fetchJson<BookManifest>("/books/manifest.json");
};

/**
 * 读取一本书的正文：内置版本近零延迟，点开立刻渲染；
 * 远端新版本由调用方在打开后用 loadRemoteBookContent 静默升级，
 * 避免「离线网络先等 6 秒超时才回退」的卡顿。
 */
export const loadBookContent = async (book: BookMeta): Promise<BookContent> =>
  fetchJson<BookContent>(`/books/${book.id}.json`);

/** 远端正文（带版本号做缓存击穿），供打开后的后台版本检查 */
export const loadRemoteBookContent = async (
  book: BookMeta
): Promise<BookContent> => {
  const suffix = book.version ? `?v=${book.version}` : "";
  const remote = await fetchJson<BookContent>(
    `${REMOTE_BASE}/books/${book.id}.json${suffix}`
  );
  if (remote?.id !== book.id) throw new Error("book id mismatch");
  return remote;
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
