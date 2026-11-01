import {
  Box,
  Button,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
  InputRightElement,
  Text,
  VStack,
} from "@chakra-ui/react";
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuSearch, LuX } from "react-icons/lu";
import CardRail from "@/components/card-rail";
import Empty from "@/components/common/empty";
import WorldCard from "@/components/world-card";
import { AggregatedWorld } from "@/components/worlds-view";
import { useLauncherConfig } from "@/contexts/config";

interface WorldSearchRailProps {
  worlds: AggregatedWorld[];
  /** 没有任何存档时（不是搜索无结果）显示的说明文案 */
  emptyDescription?: string;
  /** 没有任何存档时显示的引导操作（如跳转实例管理） */
  emptyAction?: React.ReactNode;
}

const WorldSearchRail: React.FC<WorldSearchRailProps> = ({
  worlds,
  emptyDescription,
  emptyAction,
}) => {
  const { t } = useTranslation();
  const { config } = useLauncherConfig();
  const primaryColor = config.appearance.theme.primaryColor;

  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [spinNonce, setSpinNonce] = useState(0);
  const [spinTarget, setSpinTarget] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);

  const matches = useMemo(() => {
    const q = committedQuery.trim().toLowerCase();
    if (!q) return worlds;
    return worlds.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        w.instanceName.toLowerCase().includes(q)
    );
  }, [worlds, committedQuery]);

  // keep the centred card in range as the result set changes
  useEffect(() => {
    setSelectedIndex((prev) => Math.min(prev, Math.max(0, matches.length - 1)));
  }, [matches.length]);

  const accentVar = `var(--chakra-colors-${primaryColor}-500)`;

  const runSearch = () => {
    const q = query.trim().toLowerCase();
    const list = q
      ? worlds.filter(
          (w) =>
            w.name.toLowerCase().includes(q) ||
            w.instanceName.toLowerCase().includes(q)
        )
      : worlds;
    setCommittedQuery(q);
    if (list.length === 0) {
      setSpinning(false);
      return;
    }
    setSelectedIndex(0);
    setSpinTarget(0);
    setSpinning(true);
    setSpinNonce((n) => n + 1);
  };

  const clearSearch = () => {
    setQuery("");
    setCommittedQuery("");
    setSpinning(false);
  };

  return (
    <VStack align="stretch" spacing={3} flex="1" minH={0}>
      <HStack spacing={2} flexShrink={0}>
        <InputGroup flexGrow={1} size="sm">
          <InputLeftElement h="100%" pointerEvents="none">
            <LuSearch />
          </InputLeftElement>
          <Input
            focusBorderColor={`${primaryColor}.500`}
            borderRadius="md"
            placeholder={t("AccountsPage.worldSearch.placeholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") runSearch();
            }}
          />
          {query && (
            <InputRightElement h="100%">
              <IconButton
                aria-label={t("General.clear")}
                size="xs"
                variant="ghost"
                icon={<LuX />}
                onClick={clearSearch}
              />
            </InputRightElement>
          )}
        </InputGroup>
        <Button
          size="sm"
          colorScheme={primaryColor}
          leftIcon={<LuSearch />}
          onClick={runSearch}
        >
          {t("AccountsPage.worldSearch.button")}
        </Button>
      </HStack>

      {committedQuery.trim() && (
        <Text fontSize="xs" className="secondary-text" flexShrink={0}>
          {matches.length > 0
            ? t("AccountsPage.worldSearch.results", {
                count: matches.length,
                query: committedQuery.trim(),
              })
            : t("AccountsPage.worldSearch.empty", {
                query: committedQuery.trim(),
              })}
        </Text>
      )}

      <Box flex="1" minH={0} display="flex" flexDirection="column">
        {matches.length === 0 ? (
          <Empty
            withIcon={false}
            size="sm"
            description={worlds.length === 0 ? emptyDescription : undefined}
          >
            {worlds.length === 0 ? emptyAction : null}
          </Empty>
        ) : (
          <CardRail<AggregatedWorld>
            items={matches}
            selectedIndex={selectedIndex}
            onSelect={(i) => setSelectedIndex(i)}
            spinTarget={spinTarget}
            spinNonce={spinNonce}
            caption={
              spinning && committedQuery.trim()
                ? t("AccountsPage.worldSearch.spinning", {
                    query: committedQuery.trim(),
                  })
                : undefined
            }
            ariaLabel={t("AccountsPage.worldSearch.ariaLabel")}
            accentVar={accentVar}
            renderCard={(world, state, realIndex) => (
              <WorldCard
                world={world}
                state={state}
                index={realIndex}
                onSelect={() => setSelectedIndex(realIndex)}
              />
            )}
          />
        )}
      </Box>
    </VStack>
  );
};

export default WorldSearchRail;
