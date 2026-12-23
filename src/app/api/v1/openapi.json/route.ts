import { CATEGORIES } from "@/lib/taxonomy";
import { RATE_TIERS } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

const categorySlugs = CATEGORIES.map((c) => c.slug);

const EVENT_ITEM_SCHEMA = {
  type: "object",
  required: ["id", "slug", "title", "status", "url"],
  properties: {
    id: { type: "integer" },
    slug: { type: "string" },
    title: { type: "string" },
    title_alt: { type: ["string", "null"] },
    summary: { type: ["string", "null"] },
    organizer: { type: ["string", "null"] },
    status: { type: "string", enum: ["upcoming", "open", "closing_soon", "ongoing", "closed", "ended", "unknown"] },
    days_left: { type: ["integer", "null"], description: "Days until the registration deadline (or event start when no deadline is known)." },
    mode: { type: "string", enum: ["online", "offline", "hybrid", "unknown"] },
    city: { type: ["string", "null"] },
    country: { type: ["string", "null"] },
    country_code: { type: ["string", "null"] },
    start_date: { type: ["string", "null"], format: "date" },
    end_date: { type: ["string", "null"], format: "date" },
    reg_deadline: { type: ["string", "null"] },
    deadline_kind: { type: ["string", "null"], enum: ["submission", "registration", "rolling", "unknown", null] },
    prize_raw: { type: ["string", "null"] },
    prize_cny: { type: ["number", "null"], description: "Prize pool converted to CNY." },
    prize_currency: { type: ["string", "null"] },
    cost: { type: "string", enum: ["free", "paid", "unknown"], description: "Registration fee: free, paid, or not stated by the organiser." },
    fee_amount: { type: ["number", "null"] },
    fee_currency: { type: ["string", "null"] },
    fee_cny: { type: ["number", "null"] },
    fee: {
      type: ["object", "null"],
      nullable: true,
      description: "Structured registration fee when known.",
      properties: {
        cost: { type: "string", enum: ["free", "paid", "unknown"] },
        amount: { type: ["number", "null"] },
        currency: { type: ["string", "null"] },
        cny: { type: ["number", "null"] },
        per_team: { type: "boolean" },
        raw: { type: ["string", "null"] },
      },
    },
    categories: { type: "array", items: { type: "string", enum: categorySlugs } },
    eligibility: { type: "array", items: { type: "string" } },
    tags: { type: "array", items: { type: "string" } },
    cover_image: { type: ["string", "null"] },
    official_url: { type: ["string", "null"], format: "uri" },
    apply_url: { type: ["string", "null"], format: "uri" },
    quality_score: { type: ["number", "null"] },
    source_count: { type: "integer" },
    sources: { type: "array", items: { type: "string" } },
    last_verified_at: { type: ["string", "null"], format: "date-time" },
    url: { type: "string", description: "Path of the event page on the HackDex site." },
  },
} as const;

const EVENT_FILTER_PARAMS = [
  { name: "q", in: "query", schema: { type: "string" }, description: "Free-text query (CJK-aware full-text search)." },
  { name: "category", in: "query", schema: { type: "string" }, description: "Comma-separated category slugs: " + categorySlugs.join(", ") },
  { name: "mode", in: "query", schema: { type: "string" }, description: "Comma-separated: online, offline, hybrid, unknown." },
  { name: "status", in: "query", schema: { type: "string" }, description: "Comma-separated: open, closing_soon, upcoming, ongoing, ended." },
  { name: "scope", in: "query", schema: { type: "string", enum: ["live", "all", "ended"], default: "live" } },
  { name: "continent", in: "query", schema: { type: "string" }, description: "Comma-separated continents; `online` matches online-only events." },
  { name: "country", in: "query", schema: { type: "string" }, description: "Comma-separated ISO country codes (e.g. CN,US,IN)." },
  { name: "city", in: "query", schema: { type: "string" }, description: "Comma-separated city names (as stored, e.g. 上海)." },
  { name: "elig", in: "query", schema: { type: "string" }, description: "Comma-separated eligibility keys: students, professionals, open, high_school, diversity." },
  { name: "prize", in: "query", schema: { type: "number" }, description: "Minimum prize pool in CNY." },
  { name: "closing", in: "query", schema: { type: "integer" }, description: "Deadline within N days." },
  { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Start date on or after YYYY-MM-DD." },
  { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Start date on or before YYYY-MM-DD." },
  { name: "free", in: "query", schema: { type: "string", enum: ["1"] }, description: "Only events with a known-free registration fee." },
  { name: "fee", in: "query", schema: { type: "string", enum: ["free", "paid", "amount"] }, description: "Registration fee facet: free, paid, or paid with a known amount." },
  { name: "source", in: "query", schema: { type: "string" }, description: "Comma-separated source ids (devpost, mlh, devfolio, unstop, dorahacks, hackertrip, hackathonweekly, hackathoncom, waytoagi, hackathonradar…)." },
  { name: "sort", in: "query", schema: { type: "string", enum: ["relevance", "deadline", "soon", "prize", "newest", "quality"], default: "relevance" } },
  { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "page_size", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 24 }, description: "Alias: size." },
];

const RATE_LIMIT_HEADERS_SCHEMA = {
  type: "object",
  properties: {
    "X-RateLimit-Limit": { schema: { type: "integer" }, description: "Limit of the tightest window (per-minute or per-day)." },
    "X-RateLimit-Remaining": { schema: { type: "integer" } },
    "X-RateLimit-Reset": { schema: { type: "string", format: "date-time" } },
    "X-RateLimit-Policy": { schema: { type: "string" }, description: "Human-readable policy, e.g. `anonymous; 60/min; 1000/day`." },
    "X-RateLimit-Tier": { schema: { type: "string", enum: ["anonymous", "free", "partner"] } },
  },
};

const ERROR_SCHEMA = {
  type: "object",
  required: ["error"],
  properties: {
    error: { type: "string", enum: ["rate_limited", "not_found", "unauthorized", "invalid_json", "payload_too_large", "service_unavailable"] },
    retry_after_seconds: { type: "integer" },
  },
};

const JSON_RESPONSE = (schema: unknown, description: string) => ({
  description,
  headers: RATE_LIMIT_HEADERS_SCHEMA,
  content: { "application/json": { schema } },
});

const EVENT_ITEM_REF = { $ref: "#/components/schemas/EventItem" };

const spec = {
  openapi: "3.1.0",
  info: {
    title: "HackDex Open API",
    version: "1.0.0",
    summary: "Multi-source hackathon aggregator: search, closing-soon feed, event detail and API keys.",
    description:
      "HackDex aggregates hackathons from Devpost, MLH, Devfolio, Unstop, DoraHacks, HackerTrip, HackathonWeekly, Hackathon.com, WaytoAGI and Hackathon Radar, de-duplicates them into canonical events and exposes the result as JSON. Data is licensed under MIT; attribution (link back to the event's `url` on HackDex) is appreciated. Always confirm details on the organiser's official page before paying a fee or registering.",
    license: { name: "MIT", url: "https://opensource.org/licenses/MIT" },
  },
  servers: [{ url: `${SITE}/api/v1`, description: "HackDex API v1" }],
  tags: [
    { name: "Events", description: "Search and inspect hackathons." },
    { name: "Hackathons", description: "Curated feeds." },
    { name: "Keys", description: "API key management." },
  ],
  security: [{}, { ApiKeyHeader: [] }],
  paths: {
    "/events": {
      get: {
        operationId: "searchEvents",
        tags: ["Events"],
        summary: "Search hackathons",
        description:
          "Same filters as the HackDex web search. Defaults to live events (excludes ended / registration-closed events). Supply `X-API-Key` for higher rate limits. Responses are cacheable for 60s (CDN 120s).",
        parameters: EVENT_FILTER_PARAMS,
        responses: {
          "200": JSON_RESPONSE(
            {
              type: "object",
              required: ["api_version", "query", "total", "pages", "page", "page_size", "took_ms", "generated_at", "items"],
              properties: {
                api_version: { type: "string", const: "1.0" },
                query: { type: "object", description: "Normalised filters that were applied.", additionalProperties: true },
                total: { type: "integer" },
                pages: { type: "integer" },
                page: { type: "integer" },
                page_size: { type: "integer" },
                took_ms: { type: "number" },
                generated_at: { type: "string", format: "date-time" },
                items: { type: "array", items: EVENT_ITEM_REF },
              },
            },
            "Paginated event list.",
          ),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Rate limit exceeded. `Retry-After` header is set."),
          "503": JSON_RESPONSE(ERROR_SCHEMA, "Database or service unavailable."),
        },
      },
    },
    "/events/{slug}": {
      get: {
        operationId: "getEvent",
        tags: ["Events"],
        summary: "Get one event",
        description: "Full canonical record: merged fields, per-source records (`source_records`), field provenance and confidence, fee breakdown, and the 5 most recent tracked changes.",
        parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": JSON_RESPONSE(
            {
              allOf: [
                { type: "object", properties: { api_version: { type: "string", const: "1.0" }, description: { type: ["string", "null"] }, organizer_url: { type: ["string", "null"] }, venue: { type: ["string", "null"] }, team_min: { type: ["integer", "null"] }, team_max: { type: ["integer", "null"] }, fee_raw: { type: ["string", "null"] }, fee_evidence: { type: ["string", "null"] }, fee_per_team: { type: "integer" }, field_sources: { type: "object", additionalProperties: { type: "string" } }, field_confidence: { type: "object", additionalProperties: { type: "number" } } } },
                EVENT_ITEM_REF,
                {
                  type: "object",
                  properties: {
                    source_records: { type: "array", items: { type: "object", additionalProperties: true } },
                    changes: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: { field: { type: "string" }, old_value: { type: ["string", "null"] }, new_value: { type: ["string", "null"] }, changed_at: { type: "string", format: "date-time" } },
                      },
                    },
                  },
                },
              ],
            },
            "Full event detail.",
          ),
          "301": { description: "The slug was merged into another event; follow `Location` / `detail_url`." },
          "404": JSON_RESPONSE(ERROR_SCHEMA, "Unknown slug."),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Rate limit exceeded."),
          "503": JSON_RESPONSE(ERROR_SCHEMA, "Database or service unavailable."),
        },
      },
    },
    "/hackathons/closing": {
      get: {
        operationId: "closingSoon",
        tags: ["Hackathons"],
        summary: "Closing-soon feed",
        description: "Live events whose deadline (`reg_deadline`, else 23:59:59 UTC on `start_date`) falls within the next N days, sorted by deadline ascending.",
        parameters: [
          { name: "days", in: "query", schema: { type: "integer", minimum: 1, maximum: 90, default: 14 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
          { name: "category", in: "query", schema: { type: "string" }, description: "Comma-separated category slugs." },
          { name: "mode", in: "query", schema: { type: "string" }, description: "Comma-separated: online, offline, hybrid." },
        ],
        responses: {
          "200": JSON_RESPONSE(
            {
              type: "object",
              required: ["api_version", "generated_at", "days", "total", "items"],
              properties: {
                api_version: { type: "string", const: "1.0" },
                generated_at: { type: "string", format: "date-time" },
                days: { type: "integer" },
                filters: { type: "object", properties: { category: { type: "array", items: { type: "string" } }, mode: { type: "array", items: { type: "string" } } } },
                total: { type: "integer", description: "Matching events before `limit`." },
                returned: { type: "integer" },
                items: { type: "array", items: EVENT_ITEM_REF },
              },
            },
            "Closing-soon events.",
          ),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Rate limit exceeded."),
          "503": JSON_RESPONSE(ERROR_SCHEMA, "Database or service unavailable."),
        },
      },
    },
    "/keys": {
      get: {
        operationId: "listKeys",
        tags: ["Keys"],
        summary: "List your API key metadata",
        description: "Requires a valid `X-API-Key`. Returns metadata (never secrets) for keys sharing the caller's e-mail address, or just the calling key when no e-mail was given.",
        security: [{ ApiKeyHeader: [] }],
        responses: {
          "200": JSON_RESPONSE(
            {
              type: "object",
              properties: {
                api_version: { type: "string", const: "1.0" },
                tier: { type: "string" },
                limits: { type: "object", properties: { per_minute: { type: "integer" }, per_day: { type: "integer" } } },
                keys: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "integer" }, prefix: { type: "string" }, label: { type: ["string", "null"] }, tier: { type: "string" },
                      created_at: { type: "string", format: "date-time" }, last_used_at: { type: ["string", "null"] }, revoked_at: { type: ["string", "null"] }, current: { type: "boolean" },
                    },
                  },
                },
              },
            },
            "Key metadata.",
          ),
          "401": JSON_RESPONSE(ERROR_SCHEMA, "Missing or invalid API key."),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Rate limit exceeded."),
        },
      },
      post: {
        operationId: "createKey",
        tags: ["Keys"],
        summary: "Create a free-tier API key",
        description: `Body: \`{ "label"?: string, "email"?: string }\`. Limited to 5 keys per IP per hour. The raw key is returned once and never stored in plaintext.`,
        requestBody: {
          content: {
            "application/json": {
              schema: { type: "object", properties: { label: { type: "string", maxLength: 80 }, email: { type: "string", format: "email" } } },
            },
          },
        },
        responses: {
          "201": JSON_RESPONSE(
            {
              type: "object",
              required: ["ok", "key", "prefix", "tier", "limits"],
              properties: {
                ok: { type: "boolean", const: true },
                key: { type: "string", pattern: "^hd_live_[0-9a-f]{64}$" },
                prefix: { type: "string" },
                id: { type: "integer" },
                label: { type: ["string", "null"] },
                tier: { type: "string", const: "free" },
                limits: { type: "object", properties: { per_minute: { type: "integer" }, per_day: { type: "integer" } } },
                note: { type: "string" },
              },
            },
            "Key created. Store it now.",
          ),
          "400": JSON_RESPONSE(ERROR_SCHEMA, "Malformed JSON body."),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Key creation quota (5/hour/IP) or request rate limit exceeded."),
        },
      },
    },
    "/keys/{id}": {
      delete: {
        operationId: "revokeKey",
        tags: ["Keys"],
        summary: "Revoke an API key",
        description: "Requires `X-API-Key` (or `Authorization: Bearer`). You may revoke the calling key or another key under the same e-mail address.",
        security: [{ ApiKeyHeader: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: {
          "200": JSON_RESPONSE(
            { type: "object", properties: { ok: { type: "boolean" }, id: { type: "integer" }, revoked: { type: "boolean" }, revoked_at: { type: ["string", "null"], format: "date-time" } } },
            "Key revoked (idempotent).",
          ),
          "401": JSON_RESPONSE(ERROR_SCHEMA, "Missing or invalid API key."),
          "404": JSON_RESPONSE(ERROR_SCHEMA, "No such key (or not yours)."),
          "429": JSON_RESPONSE(ERROR_SCHEMA, "Rate limit exceeded."),
        },
      },
    },
    "/api/feeds/{kind}": {
      get: {
        operationId: "publicFeed",
        tags: ["Hackathons"],
        summary: "RSS / Atom / ICS / JSON feed over any search (site route, not under /api/v1)",
        servers: [{ url: SITE }],
        description: "Whole result set (no pagination, capped at 300 items). `kind` is one of `rss`, `atom`, `ics`, `json`. Accepts the same query parameters as `/api/v1/events` (excluding page/size).",
        parameters: [
          { name: "kind", in: "path", required: true, schema: { type: "string", enum: ["rss", "atom", "ics", "json"] } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "mode", in: "query", schema: { type: "string" } },
          { name: "closing", in: "query", schema: { type: "integer" } },
          { name: "fee", in: "query", schema: { type: "string", enum: ["free", "paid", "amount"] } },
          { name: "sort", in: "query", schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Feed document (content type depends on `kind`).", content: { "application/rss+xml": { schema: { type: "string" } }, "application/atom+xml": { schema: { type: "string" } }, "text/calendar": { schema: { type: "string" } }, "application/feed+json": { schema: { type: "object" } } } },
          "404": JSON_RESPONSE(ERROR_SCHEMA, "Unknown feed kind."),
        },
      },
    },
    "/api/feeds/changes": {
      get: {
        operationId: "changesFeed",
        tags: ["Hackathons"],
        summary: "RSS feed of recent field changes",
        servers: [{ url: SITE }],
        description: "Last 30 days of tracked changes (deadline moved, prize updated, city changed…), up to 50 items.",
        responses: { "200": { description: "RSS 2.0 document.", content: { "application/rss+xml": { schema: { type: "string" } } } } },
      },
    },
    "/api/feeds/saved/{token}/{kind}": {
      get: {
        operationId: "savedFeed",
        tags: ["Hackathons"],
        summary: "Feed for a saved search token",
        servers: [{ url: SITE }],
        description: "Resolves a token created via `POST /api/subscribe` to its stored query and renders the requested feed kind.",
        parameters: [
          { name: "token", in: "path", required: true, schema: { type: "string" } },
          { name: "kind", in: "path", required: true, schema: { type: "string", enum: ["rss", "atom", "ics", "json"] } },
        ],
        responses: { "200": { description: "Feed document." }, "404": JSON_RESPONSE(ERROR_SCHEMA, "Unknown token or kind.") },
      },
    },
  },
  components: {
    securitySchemes: {
      ApiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key", description: "`hd_live_…` key from POST /api/v1/keys. `Authorization: Bearer hd_live_…` is also accepted." },
    },
    schemas: {
      EventItem: EVENT_ITEM_SCHEMA,
      Error: ERROR_SCHEMA,
    },
  },
  "x-rate-limits": Object.entries(RATE_TIERS).map(([name, t]) => ({ tier: name, per_minute: t.perMinute, per_day: t.perDay })),
};

export function GET() {
  return new Response(JSON.stringify(spec, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
