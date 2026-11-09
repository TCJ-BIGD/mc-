import {
  Box,
  Center,
  Flex,
  Icon,
  Modal,
  ModalBody,
  ModalContent,
  ModalOverlay,
  Portal,
  Text,
  Tooltip,
  useDisclosure,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LuArrowDown,
  LuArrowUp,
  LuLock,
  LuPenLine,
  LuSparkles,
} from "react-icons/lu";
import { useToast as useAppToast } from "@/contexts/toast";
import {
  BOOKS_REPO_URL,
  BookContent,
  BookMeta,
  isBookUpdated,
  loadBookContent,
  loadLibrary,
  loadLocalLibrary,
  loadRemoteBookContent,
  loadSeenBooks,
  markBookSeen,
} from "@/services/tutorial";
import styles from "@/styles/tutorial.module.css";

/** 一张教程图：标题 + 图片 + 可选说明 + 编号附注（红圈已烘焙进图里） */
interface TutorialShot {
  src: string;
  title: string;
  caption?: string;
  notes?: { n: number; text: string }[];
}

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
  /** 当前滚动到第几张（只看作顶部计数，不影响图片排布） */
  const [current, setCurrent] = useState(0);
  /** 点击单张图看原图：大图不再裁切，按原始比例完整显示 */
  const [zoom, setZoom] = useState<TutorialShot | null>(null);
  const shotRefs = useRef<(HTMLElement | null)[]>([]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const autoOpenedRef = useRef<string | null>(null);
  /** 后台版本检查用：只替换用户仍停留在的那本书 */
  const activeBookIdRef = useRef<string | null>(null);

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

  /** 一本书的所有图片：标题、说明（imgCaption 优先，缺省用 p）与编号附注 */
  const shots = useMemo<TutorialShot[]>(
    () =>
      (activeContent?.steps ?? [])
        .filter((s) => !!s.img)
        .map((s) => ({
          src: s.img as string,
          title: s.h,
          caption: s.imgCaption ?? s.p,
          notes: s.notes,
        })),
    [activeContent]
  );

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
      // 内置正文近零延迟：点开立刻出图。远端新版本随后在后台静默替换。
      const content = await loadBookContent(book);
      activeBookIdRef.current = book.id;
      setActiveBook(book);
      setActiveContent(content);
      setCurrent(0);
      shotRefs.current = [];
      onOpen();
      markBookSeen(book.id, book.updatedAt);
      setSeen(loadSeenBooks());

      loadRemoteBookContent(book)
        .then((remote) => {
          if (activeBookIdRef.current !== book.id) return;
          if ((remote.version ?? 0) > (content.version ?? 0)) {
            setActiveContent((prev) => (prev?.id === book.id ? remote : prev));
          }
        })
        .catch(() => {
          /* 离线就用内置 */
        });
    } catch {
      toast({
        title: "打开失败",
        description: `《${book.title}》的图片暂时读不出来，请稍后再试～`,
        status: "error",
      });
    }
  };

  // 欢迎弹窗的「打开使用手册」会带 ?book=<id> 跳进来，书架就绪后自动展开图册。
  // 远端 manifest 随后覆盖 books 时不重复打开（用户可能已经手动合上了）。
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

  const scrollToShot = useCallback(
    (index: number) => {
      const bounded = Math.min(
        Math.max(index, 0),
        Math.max(0, shots.length - 1)
      );
      const el = shotRefs.current[bounded];
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
      setCurrent(bounded);
    },
    [shots.length]
  );

  /** 滚动时把「第 x / N 张」更新成离视口顶部最近的那张 */
  const handleScroll = useCallback(() => {
    const container = bodyRef.current;
    if (!container || !shots.length) return;
    const top = container.getBoundingClientRect().top;
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    shotRefs.current.forEach((el, i) => {
      if (!el) return;
      const distance = Math.abs(el.getBoundingClientRect().top - top);
      if (distance < best) {
        best = distance;
        nearest = i;
      }
    });
    setCurrent(nearest);
  }, [shots.length]);

  // 键盘：Esc 分层关闭（先原图后图册）；↑/← 上一张，↓/→ 下一张
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Modal 关掉了自带 Esc（closeOnEsc=false），这里手动分层。
        if (zoom) setZoom(null);
        else {
          setZoom(null);
          onClose();
        }
        return;
      }
      if (zoom) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        scrollToShot(current + 1);
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        scrollToShot(current - 1);
      }
    };
    // 捕获阶段监听：Modal 的焦点锁会在容器上拦截冒泡的 keydown，
    // 冒泡监听收不到真实按键；capture 在锁之前触发，不受影响。
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, zoom, current, scrollToShot, onClose]);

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
        style={{
          backgroundColor: book.color,
          height: `${book.height ?? 190}px`,
        }}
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

      {/* 图册：点开就是好几张图，纵向排布，图片按原始比例完整显示 */}
      <Modal
        isOpen={isOpen}
        onClose={() => {
          setZoom(null);
          onClose();
        }}
        closeOnEsc={false}
        size="full"
        scrollBehavior="inside"
      >
        <ModalOverlay bg="blackAlpha.800" />
        <ModalContent
          display="flex"
          flexDirection="column"
          bg="#100e0b"
          color="#f2ecd9"
          boxShadow="none"
        >
          <Flex className={styles.viewerBar}>
            <Box minW={0}>
              <Text className={styles.viewerTitle} noOfLines={1}>
                {activeBook?.title}
              </Text>
              <Text className={styles.viewerSub}>
                第 {Math.min(current + 1, Math.max(1, shots.length))} /{" "}
                {shots.length} 张{activeContent?.intro ? " · 按顺序往下滑" : ""}
              </Text>
            </Box>
            <Flex gap={2}>
              <Box
                as="button"
                type="button"
                className={styles.viewerBtn}
                onClick={() => scrollToShot(current - 1)}
                aria-label="上一张"
                aria-disabled={current === 0}
              >
                <Icon as={LuArrowUp} boxSize={4} />
              </Box>
              <Box
                as="button"
                type="button"
                className={styles.viewerBtn}
                onClick={() => scrollToShot(current + 1)}
                aria-label="下一张"
                aria-disabled={current >= shots.length - 1}
              >
                <Icon as={LuArrowDown} boxSize={4} />
              </Box>
              <Box
                as="button"
                type="button"
                className={styles.viewerBtn}
                onClick={() => {
                  setZoom(null);
                  onClose();
                }}
                aria-label="关闭"
              >
                关闭
              </Box>
            </Flex>
          </Flex>

          <ModalBody
            p={0}
            ref={bodyRef}
            onScroll={handleScroll}
            className={styles.viewerBody}
          >
            <Box className={styles.viewerInner}>
              {activeContent?.intro && (
                <Text className={styles.viewerIntro}>
                  {activeContent.intro}
                </Text>
              )}

              {shots.map((shot, i) => (
                <Box
                  key={`${shot.src}-${i}`}
                  ref={(el) => {
                    shotRefs.current[i] = el;
                  }}
                  className={styles.shot}
                >
                  <Text className={styles.shotTitle}>{shot.title}</Text>
                  <Box
                    className={styles.shotFigure}
                    role="button"
                    tabIndex={0}
                    aria-label={`查看第 ${i + 1} 张原图`}
                    onClick={() => setZoom(shot)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setZoom(shot);
                      }
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shot.src} alt="" className={styles.shotImg} />
                  </Box>
                  {shot.caption && (
                    <Text className={styles.shotCaption}>{shot.caption}</Text>
                  )}
                  {!!shot.notes?.length && (
                    <Box className={styles.shotNotes}>
                      {shot.notes.map((note) => (
                        <Flex className={styles.noteItem} key={note.n}>
                          <Text className={styles.noteNum}>{note.n}</Text>
                          <Text className={styles.noteText}>{note.text}</Text>
                        </Flex>
                      ))}
                    </Box>
                  )}
                </Box>
              ))}

              {activeContent?.outro && (
                <Text className={styles.viewerOutro}>
                  {activeContent.outro}
                </Text>
              )}
            </Box>
          </ModalBody>
        </ModalContent>
      </Modal>

      {/* 原图查看：按图片自身比例完整显示，不再裁切 */}
      {zoom && (
        <Portal>
          <Box className={styles.zoomOverlay} onClick={() => setZoom(null)}>
            <Box
              className={styles.zoomCard}
              onClick={(e) => e.stopPropagation()}
            >
              <Box className={styles.zoomFigure}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={zoom.src} alt="" className={styles.zoomImg} />
              </Box>
              <Text className={styles.zoomHint}>点击空白处关闭</Text>
            </Box>
          </Box>
        </Portal>
      )}
    </Flex>
  );
};

export default TutorialPage;
