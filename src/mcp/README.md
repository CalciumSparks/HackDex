# HackDex MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io) server (stdio transport) that lets AI
assistants — Claude Desktop, Claude Code, Cursor, Cline, … — query the HackDex hackathon index
directly. It reads the same SQLite database and uses the same search layer (`src/lib/search.ts`)
as the website; it never imports Next.js code and makes no HTTP calls to the site.

## Run

```bash
# from the repository root (needs data/hackdex.db — `npm run ingest:all` creates it)
npm run mcp
# or
npx tsx src/mcp/server.ts
npx tsx src/mcp/server.ts --db ./data/hackdex.db
HACKDEX_DB=/abs/path/hackdex.db npx tsx src/mcp/server.ts
```

- `--db <path>` (or `-d <path>`) takes precedence over `HACKDEX_DB`, which takes precedence over
  the default `./data/hackdex.db` (relative to the current working directory).
- Only MCP JSON-RPC protocol messages go to **stdout**; startup diagnostics go to **stderr**.
- If the database file is missing the server still starts and reports a clear error per tool call.

## Client configuration

Claude Desktop (`claude_desktop_config.json`) / Cursor (`.cursor/mcp.json`) / Claude Code:

```json
{
  "mcpServers": {
    "hackdex": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts", "--db", "/absolute/path/to/HackDex/data/hackdex.db"],
      "cwd": "/absolute/path/to/HackDex"
    }
  }
}
```

`cwd` must be the HackDex repo root so `tsx` and `@modelcontextprotocol/sdk` resolve (or replace
`npx tsx` with the absolute path to `node_modules/.bin/tsx` / `node_modules/tsx/dist/cli.mjs`).

## Tools

| Tool | Inputs | Returns |
| --- | --- | --- |
| `search_hackathons` | `query?`, `category?` (enum of slugs), `mode?` (`online`/`offline`/`hybrid`), `closing_within_days?`, `city?` (zh or en), `country_code?`, `fee?` (`free`/`paid`), `prize_min_cny?`, `sort?`, `limit?` (default 10, max 50) | `{ query, total, returned, page, pages, generated_at, items[] }` — each item: title, dates, deadline, status, mode, city, prize, fee, categories, sources, `url` (`/events/:slug`). |
| `get_hackathon` | `slug` (required) | Full detail: summary, description (trimmed to 2000 chars), dates, deadline, eligibility, team, fee breakdown, prize, links, per-source records, field provenance/confidence. Merged slugs point to the canonical slug. |
| `closing_soon` | `days?` (default 14, max 90), `category?`, `mode?`, `limit?` (default 50, max 100) | Live events whose deadline (`reg_deadline`, else end of `start_date` UTC) falls within `days`, sorted by deadline ascending. |
| `list_sources` | — | Source registry: id, name, kind, homepage, trust weight, enabled, last status/run, last error, active record & event counts. |
| `stats` | — | Index summary: total, live, closing-within-7-days, Chinese-locale count, sources, cities, countries, last verified / last ingest, top categories / cities / countries / modes. |

Filters compose with AND; an invalid enum value is ignored rather than failing the call. Tool
errors are returned as `isError: true` with JSON `{ ok: false, error }` text.

## Notes on data

- Dates are `YYYY-MM-DD` (UTC) or full ISO timestamps; `days_left` is computed live against the
  current time, so `status` is never stale.
- `fee` is `null` when the organiser did not state a registration fee; `{ cost: "free" }` means
  explicitly free, `{ cost: "paid", amount, currency, cny, per_team }` means a fee was found.
- Always check `official_url` / `apply_url` before registering; HackDex is an aggregator.

## Smoke test

`tests/mcp.test.ts` (run via `npm test`) spawns the server with the SDK `Client` and
`StdioClientTransport` and asserts `search_hackathons` and `closing_soon` return results. It skips
gracefully when `data/hackdex.db` is absent (e.g. in CI checkouts).
