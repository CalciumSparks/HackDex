import { formatBeijing, formatDateRangeZh, formatDateZh } from "./dates";
import { formatCny } from "./money";
import { STATUS_LABELS, MODE_LABELS, type Status, type Mode } from "./taxonomy";

export { formatBeijing, formatDateRangeZh, formatDateZh, formatCny };

export function statusLabel(s: string): string {
  return STATUS_LABELS[s as Status]?.zh ?? s;
}

export function modeLabel(m: string): string {
  return MODE_LABELS[m as Mode]?.zh ?? m;
}

/** "还剩 3 天截止" / "今天截止" / "报名已截止" */
export function deadlineHint(daysLeft: number | null, status: string): string | null {
  if (status === "ended") return null;
  if (status === "ongoing") return "活动进行中";
  if (daysLeft === null) return null;
  if (status === "closed" || daysLeft < 0) return "报名已截止";
  if (daysLeft === 0) return "今天截止";
  if (daysLeft <= 30) return `${daysLeft} 天后截止`;
  return null;
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/** Deterministic gradient for events without a cover image, keyed by category or id. */
export function fallbackGradient(seed: string): { from: string; to: string } {
  const palettes: [string, string][] = [
    ["#FFE3D6", "#FFB59E"], ["#DDEBFF", "#A9C4FF"], ["#D9F2E6", "#9CD9BC"], ["#F1E6FF", "#CDB2F5"],
    ["#FFF0C7", "#F2CF7A"], ["#D6F0F5", "#96D3DD"], ["#FFE0EC", "#F4A9C4"], ["#E4E8EE", "#B4BFCB"],
  ];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const [from, to] = palettes[h % palettes.length];
  return { from, to };
}

export { formatCny as formatPrize };

/** Human-readable registration fee label: 免费 / ¥50 / S$68 / 需报名费（金额见官方）. */
export function feeLabel(ev: { cost: string; fee_amount?: number | null; fee_currency?: string | null; fee_cny?: number | null; fee_per_team?: number | null }): { text: string; kind: "free" | "paid" | "unknown" } {
  if (ev.cost === "free") return { text: "免费", kind: "free" };
  if (ev.cost === "paid") {
    const sym: Record<string, string> = { CNY: "¥", USD: "$", EUR: "€", GBP: "£", INR: "₹", SGD: "S$", CAD: "C$", AUD: "A$", HKD: "HK$", JPY: "¥", KRW: "₩", MYR: "RM", TWD: "NT$", BRL: "R$", ZAR: "R", TRY: "₺", THB: "฿", PHP: "₱", VND: "₫", NGN: "₦", IDR: "Rp" };
    if (ev.fee_amount != null && ev.fee_currency) {
      const s = sym[ev.fee_currency] ?? ev.fee_currency + " ";
      const amt = ev.fee_amount >= 1000 ? ev.fee_amount.toLocaleString("en-US") : String(ev.fee_amount);
      const cny = ev.fee_currency !== "CNY" && ev.fee_cny ? `（≈¥${ev.fee_cny.toLocaleString("en-US")}）` : "";
      return { text: `${s}${amt}${ev.fee_per_team ? "/队" : ""}${cny}`, kind: "paid" };
    }
    return { text: "需报名费", kind: "paid" };
  }
  return { text: "费用未注明", kind: "unknown" };
}
