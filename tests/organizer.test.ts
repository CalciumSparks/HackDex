import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../src/lib/db";
import { registerSources, insertEvent, indexEventFts } from "../src/lib/ingest/pipeline";
import { mergeAttached } from "../src/lib/ingest/merge";
import { finalizeRecord } from "../src/lib/ingest/normalize";
import { mintOrganizerToken, verifyOrganizerToken, applyOrganizerEdit, organizerEditableSnapshot, revokeOrganizerToken, hashOrganizerToken, isOrganizerTokenFormat } from "../src/lib/organizer";

function tmpDb(): string {
  return path.join(process.cwd(), "data", `test-org-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
}
function cleanup(p: string) {
  for (const s of ["", "-wal", "-shm"]) fs.rmSync(p + s, { force: true });
}

test("organizer token lifecycle + self-service edit records changes and sets manual override", () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    registerSources(db);
    const now = new Date("2026-12-23T00:00:00Z");
    const rec = finalizeRecord(
      { sourceId: "devpost", externalId: "o1", sourceUrl: "https://x.devpost.com", title: "Old Title Hackathon", organizer: "Acme", startDate: "2027-01-10", endDate: "2027-01-12", regDeadline: "2027-01-05T00:00:00Z", mode: "online", verifiedAt: now.toISOString() },
      now,
    );
    const merged = mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]);
    const id = insertEvent(db, merged, rec.title, rec.externalId, now.toISOString());
    indexEventFts(db, id);

    // mint + verify
    const minted = mintOrganizerToken(db, { eventId: id, organizerName: "Acme Org", contactEmail: "org@example.com" }, now);
    assert.ok(isOrganizerTokenFormat(minted.token));
    assert.ok(minted.token.startsWith("hd_org_"));
    // stored hash, not raw token
    const stored = db.prepare("SELECT token_hash FROM organizer_tokens WHERE id = ?").get(minted.id) as { token_hash: string };
    assert.equal(stored.token_hash, hashOrganizerToken(minted.token));
    assert.notEqual(stored.token_hash, minted.token);
    assert.ok(verifyOrganizerToken(db, minted.token));
    assert.equal(verifyOrganizerToken(db, "hd_org_notarealtokenvalue123456"), null);
    assert.equal(verifyOrganizerToken(db, "garbage"), null);

    // edit several fields
    const before = organizerEditableSnapshot(db.prepare("SELECT * FROM events WHERE id = ?").get(id) as never);
    assert.equal(before.title, "Old Title Hackathon");
    const res = applyOrganizerEdit(db, id, { title: "New Title Hackathon 2027", reg_deadline: "2027-01-08", mode: "hybrid", city: "上海", fee: "S$68/人", prize_raw: "总奖池 10 万元" }, { organizerName: "Acme Org", sourceLabel: "主办方自助修改（Acme Org）" }, now);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.ok(res.applied.includes("title"));
    assert.ok(res.applied.includes("reg_deadline"));
    assert.ok(res.applied.includes("fee"));

    const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(id) as Record<string, unknown>;
    assert.equal(ev.title, "New Title Hackathon 2027");
    assert.equal(ev.reg_deadline, "2027-01-08T23:59:59Z");
    assert.equal(ev.mode, "hybrid");
    assert.equal(ev.city, "上海");
    assert.equal(ev.cost, "paid");
    assert.equal(ev.fee_amount, 68);
    assert.equal(ev.fee_currency, "SGD");
    assert.ok((ev.fee_cny as number) > 0);
    assert.equal(ev.manual_override, 1);
    assert.equal(ev.verified_by, "主办方自助修改（Acme Org）");

    // change log rows written
    const changes = db.prepare("SELECT field, old_value, new_value FROM event_changes WHERE event_id = ? ORDER BY id").all(id) as { field: string; old_value: string | null; new_value: string | null }[];
    const titleChange = changes.find((c) => c.field === "title");
    assert.ok(titleChange);
    assert.equal(titleChange!.old_value, "Old Title Hackathon");
    assert.equal(titleChange!.new_value, "New Title Hackathon 2027");
    const deadlineChange = changes.find((c) => c.field === "reg_deadline");
    assert.ok(deadlineChange);

    // FTS reflects the new title
    const fts = db.prepare("SELECT title FROM events_fts WHERE rowid = ?").get(id) as { title: string };
    assert.ok(fts.title.includes("New"));

    // validation errors
    const bad = applyOrganizerEdit(db, id, { start_date: "not-a-date", end_date: "2026-01-01", reg_deadline: "2028-01-01", mode: "teleport", official_url: "javascript:alert(1)" }, { organizerName: "Acme Org" }, now);
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 4);

    // revoke → verify fails
    assert.equal(revokeOrganizerToken(db, minted.id), true);
    assert.equal(verifyOrganizerToken(db, minted.token), null);

    // expired token fails
    const expired = mintOrganizerToken(db, { eventId: id, organizerName: "Acme Org" }, new Date("2020-01-01T00:00:00Z"));
    assert.equal(verifyOrganizerToken(db, expired.token), null);
  } finally {
    db.close();
    cleanup(p);
  }
});
