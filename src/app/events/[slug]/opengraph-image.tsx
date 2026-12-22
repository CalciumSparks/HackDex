import { ImageResponse } from "next/og";
import { getDb } from "@/lib/db";
import { getEventBySlug } from "@/lib/search";
import { formatCny, formatDateRangeZh } from "@/lib/format";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "HackDex 赛事卡片";
export const dynamic = "force-dynamic";

function mask(text: string): string {
  return text.replace(/[<>&]/g, "").slice(0, 140);
}

export default async function EventOpengraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let title = "HackDex · 黑客松活动聚合搜索";
  let dateText = "";
  let placeText = "";
  let prizeText = "";
  let organizer = "";
  let statusText = "";
  let footer = "hackdex";
  try {
    const ev = getEventBySlug(getDb(), slug);
    if (ev) {
      title = mask(ev.title);
      dateText = formatDateRangeZh(ev.start_date, ev.end_date);
      placeText = ev.mode === "online" ? "线上" : [ev.city, ev.country].filter(Boolean).join(" · ") || "地点待定";
      prizeText = ev.prize_cny && ev.prize_cny > 0 ? `奖金约 ¥${formatCny(ev.prize_cny)}` : "";
      organizer = ev.organizer ? mask(ev.organizer) : "";
      const stMap: Record<string, string> = { open: "报名中", closing_soon: "即将截止", upcoming: "即将开放", ongoing: "进行中", closed: "报名已截止", ended: "已结束" };
      statusText = stMap[ev.status] ?? "";
    }
  } catch {
    /* fall through to generic card */
  }
  const metaBits = [dateText, placeText, prizeText].filter(Boolean);
  const titleSize = title.length > 46 ? 46 : title.length > 28 ? 54 : 62;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#f7f6f2", padding: "64px 72px", position: "relative" }}>
        <div style={{ position: "absolute", right: -140, bottom: -160, width: 540, height: 540, borderRadius: 270, background: "rgba(242,81,46,0.12)", display: "flex" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: "#15161c", display: "flex", alignItems: "center", justifyContent: "center", color: "#f2512e", fontSize: 30, fontWeight: 700 }}>~</div>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: "#15161c" }}>
            Hack<span style={{ color: "#f2512e" }}>Dex</span>
          </div>
          {statusText ? (
            <div style={{ display: "flex", marginLeft: 10, fontSize: 20, fontWeight: 600, color: statusText === "即将截止" || statusText === "报名中" ? "#17803d" : "#5b5f6e", background: statusText === "即将截止" ? "#ffe7df" : "#ecebe5", borderRadius: 999, padding: "6px 18px" }}>{statusText}</div>
          ) : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", fontSize: titleSize, fontWeight: 700, color: "#15161c", lineHeight: 1.18, letterSpacing: -1, maxWidth: 1040 }}>{title}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
            {metaBits.map((b) => (
              <div key={b} style={{ display: "flex", fontSize: 24, color: "#15161c", background: "#ffffff", border: "1px solid #e2e0d8", borderRadius: 12, padding: "10px 18px" }}>{b}</div>
            ))}
          </div>
          {organizer ? <div style={{ display: "flex", fontSize: 22, color: "#5b5f6e" }}>主办方：{organizer}</div> : null}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 20, color: "#8c90a0" }}>
          <div style={{ display: "flex" }}>多源聚合 · 自动去重 · 字段级溯源</div>
          <div style={{ display: "flex" }}>最终信息以主办方官方页面为准</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
