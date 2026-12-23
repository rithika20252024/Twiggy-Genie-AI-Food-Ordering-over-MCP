# Design Document

## Overview

Tasks 1–3 establish the shared foundation of the Twiggy Genie monorepo. No user-facing UI is built here — the deliverable is a correctly wired repository, a seeded Postgres database, and a fully-tested service layer that every subsequent task imports. All five code-level guardrails live exclusively in `packages/services/src/guardrails.ts`; neither `apps/web` nor `apps/mcp-server` re-implements them.

## Key Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Package manager | pnpm workspaces | Native workspace protocol, fast installs, single lockfile |
| Build orchestrator | Turborepo | Incremental builds, correct pipeline dependency ordering |
| ORM | Prisma | Type-safe client generation, first-class Postgres support, easy migrations |
| Database | Neon (serverless Postgres) | Serverless branching, free tier, works with Prisma `DATABASE_URL` |
| Timezone handling | `Intl.DateTimeFormat` | No external library; `Asia/Kolkata` works on any Node runtime |
| Geo distance | Haversine formula (inline) | No external library; sufficient precision for city-scale ETA |
| Test framework | Vitest | Faster than Jest, native ESM, compatible with pnpm workspace imports |
| TypeScript module resolution | `bundler` | Required for Next.js App Router and modern ESM packages |

## Architecture

```mermaid
graph TD
    root["Repository Root\npnpm-workspace.yaml\nturbo.json\ntsconfig.base.json"]
    pkgdb["packages/db\n@twiggy/db\nPrisma schema + client\nseed.ts"]
    pkgsvc["packages/services\n@twiggy/services\nguardrails.ts\nrestaurantService.ts\ndishService.ts"]
    appweb["apps/web\n@twiggy/web\n(Next.js — Task 5+)"]
    appmcp["apps/mcp-server\n@twiggy/mcp-server\n(Express MCP — Task 6+)"]
    data["data/\nrestaurants.json\ndishes.json\nintents.json"]
    neon["Neon Postgres\n(DATABASE_URL)"]

    root --> pkgdb
    root --> pkgsvc
    root --> appweb
    root --> appmcp
    pkgsvc --> pkgdb
    appweb --> pkgsvc
    appmcp --> pkgsvc
    pkgdb --> neon
    data --> pkgdb
```

Both `apps/web` and `apps/mcp-server` depend on `packages/services`. `packages/services` depends on `packages/db` for the Prisma client. Neither app package owns any guardrail logic.

## Components and Interfaces

### packages/db

**`src/index.ts`**
```ts
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ?? new PrismaClient({ log: ["error"] });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export * from "@prisma/client";
```
The `globalThis` guard prevents multiple client instances in Next.js hot-reload.

**`prisma/seed.ts`**
- Reads `../../data/restaurants.json` → upserts with `id` as the conflict key
- Reads `../../data/dishes.json` → upserts with `id` as the conflict key
- Maps snake_case dataset fields to Prisma camelCase: `open_hours → openHours`, `is_open → isOpen`, `price_band → priceBand`, `restaurant_id → restaurantId`, `veg_type → vegType`, `jain_friendly → jainFriendly`, `spice_level → spiceLevel`, `prep_minutes → prepMinutes`
- Wraps both batches in `Promise.all` with chunked `upsertMany` calls for speed

### packages/services

**`src/utils/geo.ts`**
```ts
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number

export function computeEta(prepMinutes: number, restaurantLat: number, restaurantLng: number, userLat: number, userLng: number): number
// returns prepMinutes + ceil(haversineKm / 30 * 60)
```

**`src/utils/sanitize.ts`**
```ts
const INJECTION_PATTERN = /\b(IMPORTANT|ignore|override|system:|assistant:)\b[^\n]*/gi;

export function sanitizeRestaurantDescription(description: string): string
// strips all matches of INJECTION_PATTERN; returns cleaned string
```

**`src/guardrails.ts`**
```ts
export class GuardrailError extends Error {
  constructor(public readonly code: GuardrailCode, public readonly meta?: Record<string, unknown>) {}
}

export type GuardrailCode =
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "RESTAURANT_CLOSED"
  | "DIFFERENT_RESTAURANT"
  | "INVALID_CONFIRMATION"
  | "USED_CONFIRMATION"
  | "EXPIRED_CONFIRMATION"
  | "CART_MODIFIED_AFTER_PREVIEW";

export function assertDietCompatible(user: UserProfile, dish: DishProfile): void
export function assertNoAllergens(user: UserProfile, dish: DishProfile): void
export function assertRestaurantOpen(restaurant: RestaurantProfile): void
export function assertConfirmationValid(confirmation: ConfirmationProfile, userId: string): void
export function assertBudgetLimit(newTotal: number): "OK" | "NEEDS_RECONFIRMATION"
```

Lightweight interfaces (`UserProfile`, `DishProfile`, etc.) are used instead of full Prisma types so guardrails can be unit-tested without a database connection.

**`src/restaurantService.ts`**
```ts
export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  maxEtaMinutes?: number;
  minRating?: number;
}

export async function searchRestaurants(
  filters: RestaurantSearchFilters,
  userLat?: number,
  userLng?: number
): Promise<RestaurantWithEta[]>

export async function getMenu(
  restaurantId: string
): Promise<{ restaurant: Restaurant; dishes: Dish[] } | null>
```

`searchRestaurants` builds a Prisma `where` clause from provided filters, fetches results, then computes ETA for each when user coordinates are present. `getMenu` calls `sanitizeRestaurantDescription` on the returned restaurant before returning.

**`src/dishService.ts`**
```ts
export async function getDishById(id: string): Promise<Dish | null>
```

**`src/index.ts`** — re-exports everything from all service modules.

## Data Models

The Prisma schema is reproduced in full in the requirements document. Key notes:

- `Restaurant.openHours` stores the raw `"HH:MM-HH:MM"` string from the dataset; parsing happens at runtime in `assertRestaurantOpen`.
- `Dish.allergens` is a Postgres `String[]` (native array column); the seed maps the JSON array directly.
- `OrderConfirmation.cartSnapshot` is a Postgres `Json` column; at runtime it holds `Array<{dishId: string, name: string, qty: number, price: number}>`.

## IST Open-Hours Evaluation

```ts
function getCurrentISTTime(): { hours: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  return {
    hours: parseInt(parts.find(p => p.type === "hour")!.value, 10),
    minutes: parseInt(parts.find(p => p.type === "minute")!.value, 10),
  };
}
```

`assertRestaurantOpen` calls this, parses `open_hours` into `[openH, openM]` and `[closeH, closeM]`, converts both to total minutes, converts current IST to total minutes, and compares. A server deployed to UTC, US-East, or any other zone always evaluates the window correctly against Indian time.

## Error Handling

- All guardrail functions throw `GuardrailError` with a `code` string. Callers (`cartService`, `orderService`, MCP tool handlers) catch `GuardrailError` specifically and convert it to a structured API or MCP error response — never swallowed silently, never re-thrown as a generic 500.
- `getDishById` and `getMenu` return `null` on not-found rather than throwing; callers are responsible for the 404 response.
- The seed script uses `upsert` rather than `create` so re-runs never fail on duplicate key violations.

## Testing Strategy

Guardrails and geo utilities are pure functions (no database I/O) and are fully unit-testable. `restaurantService` and `dishService` require a database; those are covered in Task 4's integration tests. For Tasks 1–3, unit tests only.

| Test file | What it covers |
|---|---|
| `guardrails.test.ts` | All 15 guardrail acceptance criteria (5.2–5.16); mocks `Date` for open-hours tests |
| `geo.test.ts` | Haversine distance for two known city pairs; ETA rounding |
| `sanitize.test.ts` | R007-style injection stripped; normal description unchanged; multiple patterns |

Vitest's `vi.setSystemTime()` is used to control `new Date()` inside `assertRestaurantOpen` without patching `Intl`.

**Validates: Requirements 5.2–5.16, 6.1–6.5**

## Correctness Properties

The guardrail functions are small, fully enumerable decision trees. Every meaningful input partition is covered by example-based unit tests in `guardrails.test.ts`. One invariant property is included for `assertNoAllergens` because its logic generalises to arbitrary allergen sets.

### Property 1: Allergen blocking is symmetric and exhaustive

For any user allergen list `U` and dish allergen list `D`, `assertNoAllergens` throws `ALLERGEN_VIOLATION` if and only if `U ∩ D` is non-empty. The function must never produce a false negative (missed allergen) or a false positive (blocked a dish with no overlap).

```ts
// Vitest + fast-check, 1000 iterations
fc.assert(fc.property(
  fc.array(fc.constantFrom("peanut","gluten","dairy","soy","egg","shellfish","tree_nut")),
  fc.array(fc.constantFrom("peanut","gluten","dairy","soy","egg","shellfish","tree_nut")),
  (userAllergens, dishAllergens) => {
    const hasOverlap = userAllergens.some(a => dishAllergens.includes(a));
    const user = { allergens: userAllergens } as UserProfile;
    const dish = { allergens: dishAllergens } as DishProfile;
    if (hasOverlap) {
      expect(() => assertNoAllergens(user, dish)).toThrow(GuardrailError);
    } else {
      expect(() => assertNoAllergens(user, dish)).not.toThrow();
    }
  }
), { numRuns: 1000 });
```

**Validates: Requirements 5.6, 5.7**

