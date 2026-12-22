import { ImageResponse } from "next/og";
import { getDb } from "@/lib/db";
import { getIndexStats } from "@/lib/search";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "HackDex · 黑客松活动聚合搜索";

export default async function OpengraphImage() {
  let live = 0;
  let sources = 0;
  let cities = 0;
  try {
    const st = getIndexStats(getDb());
    live = st.live;
    sources = st.sources;
    cities = st.cities;
  } catch {
    /* render a generic card if the DB is unavailable */
  }
  const chips: { n: string; label: string }[] = [
    { n: live.toLocaleString("en-US"), label: "可报名 / 进行中" },
    { n: String(sources), label: "数据源" },
    { n: String(cities), label: "城市" },
  ];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#f7f6f2", padding: "64px 72px", position: "relative" }}>
        <div style={{ position: "absolute", right: -120, top: -120, width: 520, height: 520, borderRadius: 260, background: "rgba(242,81,46,0.14)", display: "flex" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: "#15161c", display: "flex", alignItems: "center", justifyContent: "center", color: "#f2512e", fontSize: 34, fontWeight: 700 }}>~</div>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 700, color: "#15161c", letterSpacing: -0.5 }}>
            Hack<span style={{ color: "#f2512e" }}>Dex</span>
          </div>
          <div style={{ display: "flex", marginLeft: 12, fontSize: 22, color: "#5b5f6e" }}>黑客松活动聚合搜索</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontSize: 62, fontWeight: 700, color: "#15161c", lineHeight: 1.16, letterSpacing: -1.5, maxWidth: 980 }}>
            一个搜索框，找到全网<span style={{ color: "#f2512e" }}>正在报名</span>的黑客松
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#5b5f6e", maxWidth: 940 }}>
            多源采集 · 自动去重 · 字段级溯源 —— 同一场赛事只保留一条
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 16 }}>
            {chips.map((c) => (
              <div key={c.label} style={{ display: "flex", alignItems: "baseline", gap: 10, background: "#ffffff", border: "1px solid #e2e0d8", borderRadius: 14, padding: "14px 22px" }}>
                <span style={{ fontSize: 40, fontWeight: 700, color: c.label === "可报名 / 进行中" ? "#f2512e" : "#15161c" }}>{c.n}</span>
                <span style={{ fontSize: 20, color: "#5b5f6e" }}>{c.label}</span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 20, color: "#8c90a0" }}>hackdex · 多源聚合 · 自动去重</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
