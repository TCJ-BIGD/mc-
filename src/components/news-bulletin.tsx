import { Box, Text } from "@chakra-ui/react";
import { useRouter } from "next/router";
import { useEffect, useMemo, useState } from "react";
import { useLauncherConfig } from "@/contexts/config";
import { useGlobalData } from "@/contexts/global-data";
import { OtherResourceSource, OtherResourceType } from "@/enums/resource";
import { InstanceSummary } from "@/models/instance/misc";
import { NewsPostSummary } from "@/models/news-post";
import { OtherResourceInfo } from "@/models/resource";
import { MC_NEWS_SOURCE_URL } from "@/pages/discover/minecraft-news";
import { DiscoverService } from "@/services/discover";
import { ResourceService } from "@/services/resource";
import styles from "@/styles/news-bulletin.module.css";
import { ACCOUNTS_INSTANCES_BASE } from "@/utils/route";
import { cleanHtmlText } from "@/utils/string";

type Category = "mc" | "school" | "play" | "mod";

interface BulletinItem {
  id: string;
  category: Category;
  label: string;
  text: string;
  onClick: () => void;
}

const CHIP_CLASS: Record<Category, string> = {
  mc: styles.chipMc,
  school: styles.chipSchool,
  play: styles.chipPlay,
  mod: styles.chipMod,
};

/**
 * A "news flash" ticker for the launch hero. Surfaces Discover content
 * (MC news, school/community news, recent play, mod recommendations) in a
 * single auto-scrolling bar. Each item links to the relevant Discover page.
 */
const NewsBulletin = () => {
  const router = useRouter();
  const { config } = useLauncherConfig();
  const { getInstanceList } = useGlobalData();

  const [mc, setMc] = useState<NewsPostSummary[]>([]);
  const [school, setSchool] = useState<NewsPostSummary[]>([]);
  const [mods, setMods] = useState<OtherResourceInfo[]>([]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // daily Minecraft news
      try {
        const res = await DiscoverService.fetchNewsPostSummaries([
          { url: MC_NEWS_SOURCE_URL, cursor: null },
        ]);
        if (!cancelled && res.status === "success") {
          setMc(res.data.posts.slice(0, 3));
        }
      } catch {
        /* offline — leave empty */
      }

      // school / community news (user-configured sources)
      const sources = config.discoverSourceEndpoints
        .filter(([, enabled]) => enabled)
        .map(([url]) => ({ url, cursor: null }));
      if (sources.length > 0) {
        try {
          const res = await DiscoverService.fetchNewsPostSummaries(sources);
          if (!cancelled && res.status === "success") {
            setSchool(res.data.posts.slice(0, 3));
          }
        } catch {
          /* offline — leave empty */
        }
      }

      // mod pack recommendations
      try {
        const cf = await ResourceService.fetchResourceListByName(
          OtherResourceType.ModPack,
          "",
          "All",
          "All",
          "Popularity",
          OtherResourceSource.CurseForge,
          0,
          4
        );
        const mr = await ResourceService.fetchResourceListByName(
          OtherResourceType.ModPack,
          "",
          "All",
          "All",
          "relevance",
          OtherResourceSource.Modrinth,
          0,
          4
        );
        if (!cancelled) {
          const list: OtherResourceInfo[] = [];
          if (cf.status === "success") list.push(...cf.data.list);
          if (mr.status === "success") list.push(...mr.data.list);
          setMods(list.slice(0, 3));
        }
      } catch {
        /* offline — leave empty */
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [config.discoverSourceEndpoints]);

  const playInstances = useMemo<InstanceSummary[]>(() => {
    const list = getInstanceList() || [];
    return [...list]
      .sort((a, b) => (b.playTime || 0) - (a.playTime || 0))
      .slice(0, 3);
  }, [getInstanceList]);

  const items = useMemo<BulletinItem[]>(() => {
    const out: BulletinItem[] = [];
    mc.forEach((p, i) =>
      out.push({
        id: `mc-${i}`,
        category: "mc",
        label: "MC快讯",
        text: cleanHtmlText(p.title),
        onClick: () => router.push("/discover/minecraft-news"),
      })
    );
    school.forEach((p, i) =>
      out.push({
        id: `school-${i}`,
        category: "school",
        label: "学校",
        text: cleanHtmlText(p.title),
        onClick: () => router.push("/discover/community-news"),
      })
    );
    mods.forEach((m, i) =>
      out.push({
        id: `mod-${i}`,
        category: "mod",
        label: "MOD",
        text: m.name,
        onClick: () => router.push("/downloads"),
      })
    );
    playInstances.forEach((inst) =>
      out.push({
        id: `play-${inst.id}`,
        category: "play",
        label: "最近游玩",
        text: inst.name,
        onClick: () =>
          router.push(`${ACCOUNTS_INSTANCES_BASE}/details/${inst.id}`),
      })
    );
    return out;
  }, [mc, school, mods, playInstances, router]);

  const shell = (children: React.ReactNode, keyPrefix: string) => (
    <Box className={styles.bulletin} key={keyPrefix}>
      <Box className={styles.label}>
        <span className={styles.liveDot} />
        新闻快报
      </Box>
      {children}
    </Box>
  );

  if (items.length === 0) {
    return shell(
      <Box className={styles.marquee}>
        <Text className={styles.emptyText}>正在获取最新资讯…</Text>
      </Box>,
      "empty"
    );
  }

  return shell(
    <Box className={styles.marquee}>
      <Box className={styles.track}>
        {[...items, ...items].map((it, idx) => (
          <span
            key={`${it.id}-${idx}`}
            className={styles.item}
            onClick={it.onClick}
          >
            <span className={`${styles.chip} ${CHIP_CLASS[it.category]}`}>
              {it.label}
            </span>
            <span className={styles.itemText}>{it.text}</span>
            <span className={styles.sep}>•</span>
          </span>
        ))}
      </Box>
    </Box>,
    "track"
  );
};

export default NewsBulletin;
