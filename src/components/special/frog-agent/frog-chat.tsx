import {
  Box,
  HStack,
  IconButton,
  Input,
  Text,
  useColorModeValue,
} from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { LuSend, LuX } from "react-icons/lu";
import { useLauncherConfig } from "@/contexts/config";
import styles from "@/styles/frog-chat.module.css";
import {
  type AgentReply,
  type FrogLang,
  collectPageContext,
  runQueryAsync,
  uiText,
} from "./agent";

interface Message {
  id: number;
  who: "me" | "frog";
  text: string;
  done?: string;
  /** tappable clarifying options for an ambiguous request (ask flow) */
  options?: string[];
}

interface FrogChatProps {
  onClose: () => void;
  /** fired the moment the user sends, so the mascot can react (nod / blink) */
  onSpeak: () => void;
  /** true while a reply is being worked out — the frog puts on a thinking face */
  onBusy?: (busy: boolean) => void;
  /** the "跳一下" easter egg */
  onHop: () => void;
  /**
   * The mascot decides *how* the reply is executed — usually by shooting its
   * tongue at the button the reply anchors to, then pressing it. `report`
   * streams step-by-step progress (e.g. "(1/3) 打开设置") into the bubble so
   * the user can watch the guided click play out.
   */
  onPerform: (
    reply: AgentReply,
    report?: (text: string | null) => void
  ) => void;
}

/** In-app front door for the launcher's action space. Mounted only while open,
 *  so every open starts from a fresh greeting (and replays the pop-in). */
const FrogChat = ({
  onClose,
  onSpeak,
  onHop,
  onPerform,
  onBusy,
}: FrogChatProps) => {
  const router = useRouter();
  const { config, update } = useLauncherConfig();
  const primary = config.appearance.theme.primaryColor;

  const rawLang = config.general.general.language;
  const lang: FrogLang =
    rawLang === "en"
      ? "en"
      : rawLang.startsWith("zh-Hant") || rawLang === "lzh"
        ? "zh-Hant"
        : rawLang.startsWith("zh")
          ? "zh-Hans"
          : "en";

  const [messages, setMessages] = useState<Message[]>([
    { id: 0, who: "frog", text: uiText(lang, "greeting") },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const seq = useRef(1);
  const timers = useRef<number[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  // NOTE: these end up in *inline* styles, so they must be real colour values —
  // Chakra token names ("gray.100") are only resolved by Chakra's own props.
  const panelBg = useColorModeValue(
    "var(--chakra-colors-white)",
    "var(--chakra-colors-gray-800)"
  );
  const frogBg = useColorModeValue(
    "var(--chakra-colors-gray-100)",
    "var(--chakra-colors-whiteAlpha-200)"
  );
  const chipBg = useColorModeValue(
    "var(--chakra-colors-gray-100)",
    "var(--chakra-colors-whiteAlpha-200)"
  );
  const chipHoverBg = useColorModeValue(
    "var(--chakra-colors-gray-200)",
    "var(--chakra-colors-whiteAlpha-300)"
  );

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, busy]);

  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    []
  );

  const submit = (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;

    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { id: seq.current++, who: "me", text }]);
    onSpeak();
    onBusy?.(true);

    // The delay keeps the reply in step with the tongue animation: it shoots
    // out, "grabs" the request, and only then does the action land.
    timers.current.push(
      window.setTimeout(async () => {
        // Remote brain when the user configured one (Settings → 吉祥物),
        // otherwise — or on any network/API failure — the local router answers.
        // The live screen is read here (not at mount) so the model always plans
        // against the page the user is actually looking at. The recent
        // conversation (minus the scripted greeting) is replayed so the frog
        // can hold a normal multi-turn chat, not just one-shot commands.
        const reply = await runQueryAsync(
          text,
          {
            lang,
            push: (path) => void router.push(path),
            update,
            hop: onHop,
          },
          config.intelligence.agent,
          collectPageContext(router.asPath.split("?")[0], {
            "appearance.theme.colorMode": config.appearance.theme.colorMode,
            "appearance.theme.primaryColor":
              config.appearance.theme.primaryColor,
            "appearance.mascot.blockSkin": config.appearance.mascot.blockSkin,
            "appearance.mascot.frogSkin": config.appearance.mascot.frogSkin,
            "appearance.mascot.tongueEnabled": String(
              config.appearance.mascot.tongueEnabled ?? true
            ),
            language: config.general.general.language,
          }),
          messages
            .filter((m) => m.id !== 0 && m.text.trim())
            .slice(-12)
            .map((m) => ({
              role: (m.who === "me" ? "user" : "assistant") as
                | "user"
                | "assistant",
              content: m.text,
            }))
        );
        const frogId = seq.current;
        seq.current += 1;
        setMessages((m) => [
          ...m,
          {
            id: frogId,
            who: "frog",
            text: reply.say,
            done: reply.done,
            options: reply.ask?.options,
          },
        ]);
        setBusy(false);
        onBusy?.(false);
        // hand the reply to the mascot: it will fly the tongue to the control
        // this reply points at and press it on contact. When the reply is a
        // guided sequence we stream each hop into the bubble as it happens.
        if (reply.run || reply.targets?.length || reply.steps?.length) {
          const report = (text: string | null) =>
            setMessages((m) =>
              m.map((msg) =>
                msg.id === frogId
                  ? { ...msg, done: text === null ? "✓" : text }
                  : msg
              )
            );
          onPerform(reply, report);
        }
      }, 430)
    );
  };

  const suggestions: string[] = uiText(lang, "suggestions");

  return (
    <Box className={styles.panel} data-frog-agent-ui>
      <Box className={styles.tail} bg={panelBg} />
      <Box
        bg={panelBg}
        borderRadius="14px"
        boxShadow="0 10px 30px rgba(12, 20, 40, 0.18)"
        px="10px"
        pt="8px"
        pb="9px"
      >
        <HStack justify="space-between" mb="5px">
          <HStack spacing="6px">
            <Box boxSize="7px" borderRadius="full" bg={`${primary}.400`} />
            <Text fontSize="11px" fontWeight={600} opacity={0.9}>
              {uiText(lang, "title")}
            </Text>
          </HStack>
          <IconButton
            aria-label={uiText(lang, "close")}
            icon={<LuX size={12} />}
            size="xs"
            variant="ghost"
            minW="18px"
            h="18px"
            onClick={onClose}
          />
        </HStack>

        <div ref={listRef} className={styles.list}>
          {messages.map((m) => (
            <div
              key={m.id}
              className={`${styles.row} ${m.who === "me" ? styles.rowMe : ""}`}
            >
              <div
                className={styles.bubble}
                style={
                  m.who === "me"
                    ? {
                        background: `var(--chakra-colors-${primary}-500)`,
                        color: "#fff",
                      }
                    : { background: frogBg }
                }
              >
                {m.text}
                {m.done && <div className={styles.done}>{m.done}</div>}
              </div>
              {/* clarifying options: tap one to answer the frog's question */}
              {m.who === "frog" && m.options?.length ? (
                <div className={styles.chips}>
                  {m.options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={styles.chip}
                      style={{ background: chipBg }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.background = chipHoverBg)
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.background = chipBg)
                      }
                      onClick={() => {
                        // one answer is enough — collapse the chips
                        setMessages((all) =>
                          all.map((msg) =>
                            msg.id === m.id
                              ? { ...msg, options: undefined }
                              : msg
                          )
                        );
                        submit(o);
                      }}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}

          {busy && (
            <div className={styles.row}>
              <div className={styles.bubble} style={{ background: frogBg }}>
                <span className={styles.dots}>
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </div>
          )}
        </div>

        {messages.length <= 1 && (
          <div className={styles.chips}>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                className={styles.chip}
                style={{ background: chipBg }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.background = chipHoverBg)
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.background = chipBg)
                }
                onClick={() => submit(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}

        <HStack spacing="5px" mt="7px">
          <Input
            size="xs"
            value={input}
            autoFocus
            placeholder={uiText(lang, "placeholder")}
            borderRadius="8px"
            fontSize="12px"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
          />
          <IconButton
            aria-label={uiText(lang, "send")}
            icon={<LuSend size={12} />}
            size="xs"
            colorScheme={primary}
            isDisabled={!input.trim() || busy}
            onClick={() => submit(input)}
          />
        </HStack>
      </Box>
    </Box>
  );
};

export default FrogChat;
