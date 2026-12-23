import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../src/lib/db";
import { registerSources, insertEvent, indexEventFts } from "../src/lib/ingest/pipeline";
import { mergeAttached } from "../src/lib/ingest/merge";
import { finalizeRecord } from "../src/lib/ingest/normalize";
import { createTeamPost, createProject } from "../src/lib/community";
import { createComment, moderateContent } from "../src/lib/posts";

test("hidden team post / project rejects new comments", () => {
  const p = path.join(process.cwd(), "data", `test-posts-extra-${Date.now()}.db`);
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    registerSources(db);
    const now = new Date("2026-12-23T00:00:00Z");
    const rec = finalizeRecord({ sourceId: "devpost", externalId: "px", sourceUrl: "https://x.devpost.com", title: "Post Test Hackathon", startDate: "2027-02-01", endDate: "2027-02-03", regDeadline: "2027-01-25T00:00:00Z", mode: "online", verifiedAt: now.toISOString() }, now);
    const id = insertEvent(db, mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]), rec.title, rec.externalId, now.toISOString());
    indexEventFts(db, id);
    const tp = createTeamPost(db, { event_id: id, author_name: "alice", looking_for: "队友", message: "hi" });
    assert.equal(createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "bob", body: "可以吗" }).ok, true);
    assert.equal(moderateContent(db, "team_post", tp.id, "hide"), true);
    const blocked = createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "bob", body: "隐藏后评论" });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 403);
    assert.equal(moderateContent(db, "team_post", tp.id, "restore"), true);
    assert.equal(createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "bob", body: "恢复后可以" }).ok, true);

    const pr = createProject(db, { title: "测试项目", summary: "一个用于测试的作品摘要", tags: ["ai"] });
    assert.equal(moderateContent(db, "project", pr.id, "hide"), true);
    const pblocked = createComment(db, { targetType: "project", targetId: pr.id, authorName: "bob", body: "隐藏项目评论" });
    assert.equal(pblocked.ok, false);
    assert.equal(pblocked.status, 403);
  } finally {
    db.close();
    for (const s of ["", "-wal", "-shm"]) fs.rmSync(p + s, { force: true });
  }
});
