# Twiggy Genie 🧞

An AI-powered food ordering system. Order food from any MCP-capable AI assistant — Claude, Cursor, or Genie, Twiggy's own chat — using natural language. The system enforces dietary restrictions, allergen blocks, and ordering safety rules entirely in code, not prompts.

## Architecture

- **`packages/db`** — Prisma schema + Neon Postgres client + seed (120 restaurants, 3,000 dishes)
- **`packages/services`** — Shared business logic: guardrails, restaurant/dish queries, cart, orders
- **`apps/web`** — Next.js: Genie streaming chat UI + REST API routes
- **`apps/mcp-server`** — Express: Streamable HTTP MCP server at `/mcp`

## Tech Stack

| Layer | Technology |
|---|---|
| Package manager | pnpm workspaces + Turborepo |
| Language | TypeScript 5 (strict) |
| Frontend | Next.js 15 (App Router) |
| AI SDK | Vercel AI SDK + `@ai-sdk/google` (Gemini) |
| MCP | `@modelcontextprotocol/sdk` (Streamable HTTP) |
| Backend | Express 4 |
| ORM | Prisma 5 |
| Database | Neon (serverless Postgres) |
| Tests | Vitest + fast-check |

## Quick Start

```bash
# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env.local
# Fill in DATABASE_URL and GOOGLE_GENERATIVE_AI_API_KEY

# Push schema to Neon and seed the database
pnpm --filter @twiggy/db db:push
pnpm --filter @twiggy/db db:seed

# Start the dev servers
pnpm dev
```

## Getting a Test Token

The automated test suite uses `POST /api/eval/token` to create a fresh isolated user and obtain a bearer token. No sign-up required.

```bash
curl -X POST https://<your-deployment>/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
# Response: {"token": "clx..."}
```

The returned token is valid as the MCP Bearer token and as the `Authorization: Bearer <token>` header for all API routes.

**Diet values:** `veg` | `jain` | `eggetarian` | `nonveg`  
**Cities:** `Bengaluru` | `Mumbai` | `Delhi` | `Hyderabad` | `Chennai` | `Pune`

## MCP Server

**Endpoint:** `https://<your-mcp-server>/mcp`  
**Transport:** Streamable HTTP (POST + GET)  
**Auth:** `Authorization: Bearer <token>`

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
# Connect to: https://<your-mcp-server>/mcp
# Add header: Authorization: Bearer <token-from-eval-endpoint>
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-mcp-server>/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

## MCP Client Setup

**Endpoint:** `https://<your-mcp-server>/mcp`  
**Transport:** Streamable HTTP (POST + GET)  
**Auth:** `Authorization: Bearer <token>`

All MCP clients **must** send:

```
Accept: application/json, text/event-stream
```

This header is required by the Streamable HTTP transport to signal that the client can handle both JSON responses and SSE streams.

### Nine available tools

| Tool | Description |
|---|---|
| `search_restaurants` | Filter by city, cuisine, diet, price, ETA, rating |
| `get_menu` | Full dish list for a restaurant |
| `add_to_cart` | Add a dish (enforces diet + allergen guardrails). Pass `replace_cart: true` to clear an existing cart from a different restaurant before adding. |
| `view_cart` | Current cart with totals |
| `preview_order` | Snapshot cart → returns `confirmation_id` (valid 5 min) |
| `place_order` | Place order using `confirmation_id` |
| `track_order` | Live order status |
| `cancel_order` | Cancel a PLACED or ACCEPTED order |
| `get_past_orders` | Recent order history (newest-first) with items and totals |

> **DIFFERENT_RESTAURANT**: if `add_to_cart` returns a `DIFFERENT_RESTAURANT` error, the user's cart already belongs to another restaurant. Ask the user whether to clear it, then call `add_to_cart` again with `replace_cart: true`.

## Eval Results

See [EVAL_RESULTS.md](./EVAL_RESULTS.md) for per-intent detail.

| Metric | Value |
|---|---|
| Intents tested (service-path) | 32 of 40 (8 SKIPPED-agent) |
| Task success rate | 93.8% (30/32) |
| Constraint violations | 0 |
| Avg tool calls | 3.13 |
| Avg latency | 2025 ms |
| Est. token cost | 0 (deterministic service-path mode) |

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Neon Postgres connection string |
| `GOOGLE_GENERATIVE_AI_API_KEY` | ✅ | Gemini API key |
| `GEMINI_MODEL` | Optional | Model name (default: `gemini-2.5-flash`) |
| `NEXT_PUBLIC_MCP_URL` | Optional | MCP server URL (default: `http://localhost:3001/mcp`) |
| `MCP_PORT` | Optional | MCP server port (default: `3001`) |
| `JWT_SECRET` | ✅ | Secret for session tokens |

## Development

```bash
pnpm test          # Run all tests
pnpm build         # Build all packages
pnpm eval          # Run M6 eval suite (requires running servers)
pnpm --filter @twiggy/db db:studio  # Open Prisma Studio
```
