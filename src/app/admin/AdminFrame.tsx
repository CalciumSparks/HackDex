import type { ReactNode } from "react";
import { adminGate, pendingCounts } from "@/lib/adminAuth";
import { getDb } from "@/lib/db";
import { AdminLoginRequired, AdminNav } from "./AdminNav";

/**
 * Server-side shell shared by `/admin/*` pages: enforces the admin session (or HACKDEX_ADMIN_OPEN),
 * then renders the sub-nav with live pending-queue counts above the page content.
 */
export async function AdminFrame({ children }: { children: ReactNode }) {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;
  const counts = pendingCounts(getDb());
  const actor = { label: gate.user?.handle ?? (gate.mode === "open" ? "open" : "admin"), mode: gate.mode };
  return (
    <>
      <AdminNav counts={counts} actor={actor} />
      {children}
    </>
  );
}
