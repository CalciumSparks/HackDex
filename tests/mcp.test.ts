import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ROOT = process.cwd();
const LIVE_DB = path.join(ROOT, "data", "hackdex.db");

function toolText(res: unknown): string {
  const content = ((res as { content?: unknown } | null)?.content ?? []) as { type: string; text?: string }[];
  return content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

async function startClient(env: Record<string, string>): Promise<{ client: Client; transport: StdioClientTransport; close: () => Promise<void> }> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    // `--import tsx` loads the TypeScript loader in-process; works on every platform.
    args: ["--import", "tsx", path.join(ROOT, "src", "mcp", "server.ts")],
    cwd: ROOT,
    env: { ...(process.env as Record<string, string>), ...env },
    stderr: "pipe",
  });
  const client = new Client({ name: "hackdex-test-client", version: "1.0.0" });
  await client.connect(transport);
  return {
    client,
    transport,
    close: async () => {
      await client.close();
    },
  };
}

// ---------------------------------------------------------------------------
// MCP server over stdio (live DB — skipped when data/hackdex.db is missing)
// ---------------------------------------------------------------------------

test("MCP server: lists tools and answers search_hackathons / closing_soon / stats / list_sources", { skip: !fs.existsSync(LIVE_DB) && "data/hackdex.db not present" }, async () => {
  const { client, close } = await startClient({ HACKDEX_DB: LIVE_DB });
  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["closing_soon", "get_hackathon", "list_sources", "search_hackathons", "stats"]);

    const search = await client.callTool({ name: "search_hackathons", arguments: { query: "agent", limit: 3 } });
    assert.notEqual(search.isError, true, `search_hackathons errored: ${toolText(search)}`);
    const searchJson = JSON.parse(toolText(search)) as { total: number; items: { slug: string; title: string; url: string; status: string }[] };
    assert.ok(searchJson.items.length >= 1, "search_hackathons should return at least 1 item for 'agent'");
    assert.ok(searchJson.items.length <= 3, "limit=3 must be respected");
    for (const it of searchJson.items) {
      assert.equal(typeof it.slug, "string");
      assert.equal(it.url, `/events/${it.slug}`);
    }

    const closing = await client.callTool({ name: "closing_soon", arguments: { days: 30, limit: 5 } });
    assert.notEqual(closing.isError, true, `closing_soon errored: ${toolText(closing)}`);
    const closingJson = JSON.parse(toolText(closing)) as { days: number; total: number; items: { slug: string }[] };
    assert.equal(closingJson.days, 30);
    assert.ok(closingJson.items.length >= 1, "closing_soon(30) should return at least 1 item against the live DB");
    assert.ok(closingJson.items.length <= 5);

    const detail = await client.callTool({ name: "get_hackathon", arguments: { slug: searchJson.items[0].slug } });
    assert.notEqual(detail.isError, true, `get_hackathon errored: ${toolText(detail)}`);
    const detailJson = JSON.parse(toolText(detail)) as { slug: string; sources: unknown[] };
    assert.equal(detailJson.slug, searchJson.items[0].slug);
    assert.ok(Array.isArray(detailJson.sources));

    const stats = await client.callTool({ name: "stats", arguments: {} });
    assert.notEqual(stats.isError, true);
    const statsJson = JSON.parse(toolText(stats)) as { total: number; live: number; sources: number };
    assert.ok(statsJson.total > 0);
    assert.ok(statsJson.sources > 0);

    const sources = await client.callTool({ name: "list_sources", arguments: {} });
    assert.notEqual(sources.isError, true);
    const sourcesJson = JSON.parse(toolText(sources)) as { sources: { id: string; trust_weight: number }[] };
    assert.ok(sourcesJson.sources.length > 0);
    assert.ok(sourcesJson.sources.every((s) => typeof s.id === "string" && typeof s.trust_weight === "number"));
  } finally {
    await close();
  }
});

test("MCP server: reports a clear tool error when the database is missing", async () => {
  const missing = path.join(ROOT, "data", `does-not-exist-${Date.now()}.db`);
  const { client, close } = await startClient({ HACKDEX_DB: missing });
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    const res = await client.callTool({ name: "search_hackathons", arguments: { query: "agent" } });
    assert.equal(res.isError, true);
    const json = JSON.parse(toolText(res)) as { ok: boolean; error: string };
    assert.equal(json.ok, false);
    assert.match(json.error, /database not found/i);
  } finally {
    await close();
  }
});
