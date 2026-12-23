import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { DEFAULT_QUERY, searchAll } from "@/lib/search";
import { toLightEvent, type LightEvent } from "@/lib/recommend";
import { MeView } from "./MeView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "我的 HackDex · 收藏与推荐",
  description: "在本机浏览器中管理你收藏的黑客松、浏览记录与兴趣方向，并查看根据它们生成的个性化推荐。所有数据只保存在本机浏览器（localStorage），不会上传。",
  robots: { index: false, follow: true },
};

/**
 * "我的 HackDex": favorites, dismissed, recently viewed, interests and personalized
 * recommendations. All user state lives in the browser's localStorage, so this page
 * only ships a lightweight candidate list (top live events) for client-side scoring.
 */
export default function MePage() {
  const db = getDb();
  const live = searchAll(db, { ...DEFAULT_QUERY, scope: "live", sort: "relevance" });
  const candidates: LightEvent[] = live.slice(0, 200).map(toLightEvent);
  return <MeView candidates={candidates} />;
}
