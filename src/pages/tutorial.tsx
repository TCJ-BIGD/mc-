import {
  Box,
  Center,
  Flex,
  Icon,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalOverlay,
  Portal,
  Text,
  Tooltip,
  useDisclosure,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuChevronLeft,
  LuChevronRight,
  LuLock,
  LuPenLine,
  LuSparkles,
} from "react-icons/lu";
import { useToast as useAppToast } from "@/contexts/toast";
import {
  BOOKS_REPO_URL,
  BookContent,
  BookMark,
  BookMeta,
  BookNote,
  isBookUpdated,
  loadBookContent,
  loadLibrary,
  loadLocalLibrary,
  loadSeenBooks,
  markBookSeen,
} from "@/services/tutorial";
import styles from "@/styles/tutorial.module.css";

/** 一「纸」内容：可选小节标题 + 正文段落 + 可选插图 */
interface BookBlock {
  h?: string;
  p: string;
  img?: string;
  imgCaption?: string;
  marks?: BookMark[];
  notes?: BookNote[];
}

/** 目录条目：章节名 + 起始页码（1 起算，含目录页自身） */
interface TocEntry {
  name: string;
  page: number;
}

/**
 * 把一本书的内容拆成 MC 书页，并在最前面插入目录页：
 * 目录 → 导语 → 每个小节（含插图）→ 结语，一页只讲一件事，
 * 双页展开时左右各呈现一页。
 */
const buildPages = (
  book: BookMeta,
  content: BookContent
): { blocks?: BookBlock[]; toc?: TocEntry[] }[] => {
  const sections: { blocks: BookBlock[]; name?: string }[] = [];
  if (content.intro)
    sections.push({ blocks: [{ p: content.intro }], name: "写在前面" });
  (content.steps ?? []).forEach((s) =>
    sections.push({
      blocks: [
        {
          h: s.h,
          p: s.p,
          img: s.img,
          imgCaption: s.imgCaption,
          marks: s.marks,
          notes: s.notes,
        },
      ],
      name: s.h,
    })
  );
  if (content.outro)
    sections.push({ blocks: [{ p: content.outro }], name: "结语" });

  // 目录页自己占第 1 页，正文从第 2 页开始
  const toc: TocEntry[] = sections.map((s, i) => ({
    name: s.name ?? "",
    page: i + 2,
  }));

  return [{ toc }, ...sections.map((s) => ({ blocks: s.blocks }))];
};

/**
 * 截图上的手绘红圈 + 编号徽章。坐标全部是图片宽/高的百分比，所以书页里的
 * 缩略图与点开后的大图共用同一份数据，缩放时永远对准同一个控件。
 */
const MarkLayer = ({
  marks,
  large,
}: {
  marks?: BookMark[];
  large?: boolean;
}) => (
  <>
    {(marks ?? []).map((m) => (
      <Box
        key={m.n}
        className={`${styles.markGroup} ${large ? styles.markGroupLarge : ""}`}
        style={{
          left: `${m.x - m.w / 2}%`,
          top: `${m.y - m.h / 2}%`,
          width: `${m.w}%`,
          height: `${m.h}%`,
        }}
      >
        <Box className={styles.redMark} />
        <Text className={styles.markBadge}>{m.n}</Text>
      </Box>
    ))}
  </>
);

/** 一页羊皮纸：缝线 / 花纹角饰、右上角页码、目录或正文 */
const BookPage = ({
  page,
  num,
  total,
  bookTitle,
  right,
  onJump,
  onZoom,
}: {
  page: { blocks?: BookBlock[]; toc?: TocEntry[] } | undefined;
  num: number;
  total: number;
  bookTitle?: string;
  right?: boolean;
  onJump?: (page: number) => void;
  onZoom?: (src: string, marks?: BookMark[], caption?: string) => void;
}) => (
  <Box className={`${styles.mcPage} ${right ? styles.mcPageRight : ""}`}>
    {/* 左缘缝线：只有左页缝，右页留出装订位 */}
    {!right && (
      <Box className={styles.mcStitches}>
        {Array.from({ length: 9 }, (_, i) => (
          <Box className={styles.mcStitch} key={i} />
        ))}
      </Box>
    )}
    {right && <Box className={styles.mcCurl} />}
    <Box className={styles.mcCorners} />
    {page && (
      <Text className={styles.mcPageNum}>
        第 {num} 页 / 共 {total} 页
      </Text>
    )}

    {/* 目录页 */}
    {page?.toc && (
      <>
        {bookTitle && <Text className={styles.mcBookTitle}>{bookTitle}</Text>}
        <Text className={styles.mcChapterTitle}>目 录</Text>
        <Box className={styles.mcTocList}>
          {page.toc.map((e) => (
            <Box
              as="button"
              type="button"
              key={`${e.name}-${e.page}`}
              className={styles.mcTocItem}
              onClick={() => onJump?.(e.page)}
            >
              <Text className={styles.mcTocName}>{e.name}</Text>
              <Box className={styles.mcTocDots} />
              <Text className={styles.mcTocPage}>{e.page}</Text>
            </Box>
          ))}
        </Box>
      </>
    )}

    {/* 正文页 */}
    {page?.blocks?.map((b, i) => (
      <Box key={i}>
        {b.h && <Text className={styles.mcChapterTitle}>{b.h}</Text>}
        <Text className={styles.mcParagraph}>{b.p}</Text>
        {b.img && (
          <Box className={styles.mcFigure}>
            <Box
              className={styles.figureWrap}
              role="button"
              tabIndex={0}
              aria-label="放大查看插图"
              onClick={() => b.img && onZoom?.(b.img, b.marks, b.imgCaption)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && b.img) {
                  e.preventDefault();
                  onZoom?.(b.img, b.marks, b.imgCaption);
                }
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={b.img}
                alt={b.imgCaption ?? b.h ?? ""}
                className={styles.mcFigureImg}
              />
              <MarkLayer marks={b.marks} />
            </Box>
          </Box>
        )}
        {b.imgCaption && (
          <Text className={styles.mcFigCaption}>{b.imgCaption}</Text>
        )}
        {!!b.notes?.length && (
          <Box className={styles.noteList}>
            {b.notes.map((n) => (
              <Flex key={n.n} className={styles.noteItem}>
                <Box className={styles.noteNum}>{n.n}</Box>
                <Text className={styles.noteText}>{n.text}</Text>
              </Flex>
            ))}
          </Box>
        )}
      </Box>
    ))}
  </Box>
);

const TutorialPage = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const toast = useAppToast();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [books, setBooks] = useState<BookMeta[] | null>(null);
  const [seen, setSeen] = useState<Record<string, string>>(() =>
    loadSeenBooks()
  );
  const [activeBook, setActiveBook] = useState<BookMeta | null>(null);
  const [activeContent, setActiveContent] = useState<BookContent | null>(null);
  /** 当前展开的是第几个「跨页」（一个跨页 = 左右两页） */
  const [spread, setSpread] = useState(0);
  /** 点插图看大图：书页缩略图只有约 300px 宽，不放大看不清界面文字 */
  const [zoom, setZoom] = useState<{
    src: string;
    marks?: BookMark[];
    caption?: string;
  } | null>(null);
  const autoOpenedRef = useRef<string | null>(null);

  // 书架两级加载：先用本地（缓存/内置）即时渲染，零等待；
  // 远端 manifest 随后静默覆盖。远端失败时保持现状，绝不清空书架。
  useEffect(() => {
    let alive = true;
    loadLocalLibrary()
      .then((manifest) => {
        if (alive && manifest.books?.length) setBooks(manifest.books);
      })
      .catch(() => {
        /* 本地都没有（几乎不可能）：保持空槽占位 */
      });
    loadLibrary()
      .then(({ manifest }) => {
        if (alive && manifest.books?.length) setBooks(manifest.books);
      })
      .catch(() => {
        /* 远端失败：保留已渲染的本地书架 */
      });
    return () => {
      alive = false;
    };
  }, []);

  const pages = useMemo(
    () =>
      activeBook && activeContent ? buildPages(activeBook, activeContent) : [],
    [activeBook, activeContent]
  );
  const spreadCount = Math.max(1, Math.ceil(pages.length / 2));

  const openBook = async (book: BookMeta) => {
    if (book.status !== "available") {
      const pct = book.progress ?? 0;
      toast({
        title: "敬请期待",
        description: pct
          ? `《${book.title}》正在编写中（${pct}%），先看看已经上架的《生存第一天》吧～`
          : `《${book.title}》正在编写中，先看看已经上架的《生存第一天》吧～`,
        status: "info",
      });
      return;
    }
    try {
      const content = await loadBookContent(book);
      setActiveBook(book);
      setActiveContent(content);
      setSpread(0);
      onOpen();
      markBookSeen(book.id, book.updatedAt);
      setSeen(loadSeenBooks());
    } catch {
      toast({
        title: "打开失败",
        description: `《${book.title}》的内容暂时读不出来，请稍后再试～`,
        status: "error",
      });
    }
  };

  // 欢迎弹窗的「打开使用手册」会带 ?book=<id> 跳进来，书架就绪后自动翻书。
  // 远端 manifest 随后覆盖 books 时不重复打开（用户可能已经手动合上了书）。
  useEffect(() => {
    const id = router.query.book;
    if (typeof id !== "string" || !books?.length) return;
    if (autoOpenedRef.current === id) return;
    const book = books.find((b) => b.id === id && b.status === "available");
    if (!book) return;
    autoOpenedRef.current = id;
    void openBook(book);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.query.book, books]);

  /** 从目录跳转：page 是 1 起算的页码 */
  const jumpToPage = (page: number) => {
    const idx = Math.min(Math.max(page - 1, 0), pages.length - 1);
    setSpread(Math.floor(idx / 2));
  };

  const prevSpread = () => setSpread((s) => Math.max(0, s - 1));
  const nextSpread = () => setSpread((s) => Math.min(spreadCount - 1, s + 1));

  // 键盘翻页：← → 与 MC 书的翻页习惯一致
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // 放大看图时 ←/→ 不该顺带翻页
      if (zoom) {
        if (e.key === "Escape") setZoom(null);
        return;
      }
      if (e.key === "ArrowLeft") prevSpread();
      if (e.key === "ArrowRight") nextSpread();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, spreadCount, zoom]);

  const leftNum = spread * 2 + 1;
  const rightNum = spread * 2 + 2;
  const leftPage = pages[leftNum - 1];
  const rightPage = pages[rightNum - 1];

  const renderBook = (book: BookMeta) => {
    const available = book.status === "available";
    const progress = book.progress ?? 0;
    const isNew = isBookUpdated(book, seen);
    const tooltip = available
      ? isNew
        ? `有更新！点击阅读《${book.title}》`
        : `点击阅读《${book.title}》`
      : progress
        ? `编写中 · ${progress}%`
        : "正在编写中，敬请期待";
    const inner = (
      <Box
        className={`${styles.book} ${
          available ? styles.available : styles.locked
        }`}
        style={{ backgroundColor: book.color, height: `${book.height}px` }}
      >
        {isNew && (
          <Box className={styles.newBadge}>
            <Icon as={LuSparkles} boxSize={2.5} />
          </Box>
        )}
        <Text className={styles.bookTitle}>{book.title}</Text>
        {!available && (
          <Center className={styles.lockBadge}>
            <Icon as={LuLock} boxSize={3} />
            <span>{progress ? `编写中 ${progress}%` : "敬请期待"}</span>
            {progress > 0 && (
              <Box className={styles.spineProgress}>
                <Box
                  className={styles.spineProgressFill}
                  style={{ width: `${Math.min(100, progress)}%` }}
                />
              </Box>
            )}
          </Center>
        )}
      </Box>
    );
    return (
      <Tooltip key={book.id} label={tooltip} placement="top" hasArrow>
        <Box
          as="button"
          type="button"
          onClick={() => void openBook(book)}
          aria-label={tooltip}
          p={0}
          bg="transparent"
          border="none"
          cursor={available ? "pointer" : "not-allowed"}
        >
          {inner}
        </Box>
      </Tooltip>
    );
  };

  // 目录未加载完成时先给书架占位，避免版面跳动
  const shelves: (BookMeta | null)[][] = useMemo(() => {
    const perShelf = 4;
    const total = 8;
    const list: (BookMeta | null)[] = books
      ? [
          ...books,
          ...Array.from(
            { length: Math.max(0, total - books.length) },
            () => null
          ),
        ]
      : Array.from({ length: total }, () => null);
    const out: (BookMeta | null)[][] = [];
    for (let i = 0; i < list.length; i += perShelf)
      out.push(list.slice(i, i + perShelf));
    return out;
  }, [books]);

  return (
    <Flex direction="column" minH="100%">
      <Flex align="flex-start" justify="space-between" gap={4} mb={5}>
        <Box>
          <Text fontSize="xl" fontWeight="700">
            {t("HeadNavBar.navList.tutorial")}
          </Text>
          <Text fontSize="sm" className="secondary-text" mt={1}>
            想入坑 Minecraft 却不知从何下手？点击书架上发光的书本开始阅读；
            带进度条的书正在由社区编写，写完就会自动出现在你的书架上。
          </Text>
        </Box>
        <Tooltip label="到书籍仓库提交你的教程" placement="left" hasArrow>
          <Box
            as="button"
            type="button"
            className={styles.contributeBtn}
            onClick={() => window.open(BOOKS_REPO_URL, "_blank")}
          >
            <Icon as={LuPenLine} boxSize={4} />
            想写书？
          </Box>
        </Tooltip>
      </Flex>

      <Box className={styles.bookcase}>
        {shelves.map((shelf, shelfIndex) => (
          <Box className={styles.shelf} key={shelfIndex}>
            <Flex className={styles.books}>
              {shelf.map((book, i) =>
                book ? (
                  renderBook(book)
                ) : (
                  <Box
                    key={`placeholder-${shelfIndex}-${i}`}
                    className={styles.emptySlot}
                  />
                )
              )}
            </Flex>
            <Box className={styles.plank} />
          </Box>
        ))}
      </Box>

      {/* 「书与笔」式阅读弹窗：深红棕封面框 + 羊皮纸双页 */}
      <Modal
        isOpen={isOpen}
        onClose={() => {
          setZoom(null);
          onClose();
        }}
        scrollBehavior="inside"
      >
        <ModalOverlay bg="blackAlpha.700" />
        <ModalContent
          bg="transparent"
          boxShadow="none"
          maxWidth="780px"
          width="min(780px, 94vw)"
          my="auto"
          overflow="visible"
        >
          <ModalCloseButton color="#f2ecd9" />
          <ModalBody p={0}>
            <Box className={styles.mcBook}>
              <Box className={styles.mcSpread}>
                <BookPage
                  page={leftPage}
                  num={leftNum}
                  total={pages.length}
                  bookTitle={activeBook?.title}
                  onJump={jumpToPage}
                  onZoom={(src, marks, caption) =>
                    setZoom({ src, marks, caption })
                  }
                />
                <BookPage
                  page={rightPage}
                  num={rightNum}
                  total={pages.length}
                  right
                  onZoom={(src, marks, caption) =>
                    setZoom({ src, marks, caption })
                  }
                />
              </Box>
              <Flex className={styles.mcControls}>
                <Box
                  as="button"
                  type="button"
                  className={styles.mcBtn}
                  onClick={prevSpread}
                  aria-disabled={spread === 0}
                  aria-label="上一页"
                >
                  <Icon as={LuChevronLeft} boxSize={5} />
                </Box>
                <Text className={styles.mcSpreadLabel}>
                  第 {leftNum}
                  {rightPage ? `–${rightNum}` : ""} 页 / 共 {pages.length} 页
                </Text>
                <Box
                  as="button"
                  type="button"
                  className={styles.mcBtn}
                  onClick={nextSpread}
                  aria-disabled={spread >= spreadCount - 1}
                  aria-label="下一页"
                >
                  <Icon as={LuChevronRight} boxSize={5} />
                </Box>
              </Flex>
            </Box>
          </ModalBody>
        </ModalContent>
      </Modal>

      {/* 插图放大：书页缩略图太窄，点开才能看清界面文字与红圈 */}
      {zoom && (
        <Portal>
          <Box className={styles.zoomOverlay} onClick={() => setZoom(null)}>
            <Box
              className={styles.zoomCard}
              onClick={(e) => e.stopPropagation()}
            >
              <Box className={styles.zoomFigure}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={zoom.src}
                  alt={zoom.caption ?? "插图"}
                  className={styles.zoomImg}
                />
                <MarkLayer marks={zoom.marks} large />
              </Box>
              <Text className={styles.zoomHint}>
                {zoom.caption ? `${zoom.caption} · ` : ""}点击空白处关闭
              </Text>
            </Box>
          </Box>
        </Portal>
      )}
    </Flex>
  );
};

export default TutorialPage;
