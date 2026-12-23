# Requirements Document

## Introduction

This spec covers Tasks 1–3 of the Twiggy Genie implementation: bootstrapping a pnpm + Turborepo TypeScript monorepo, defining the Prisma database schema and seeding it from the official dataset, and implementing the shared service layer (`packages/services`) with restaurant queries, Haversine ETA, and all code-level guardrails. The output of these three tasks is the foundation every subsequent task (MCP server, Next.js app, Genie UI) depends on.

## Glossary

- **Monorepo**: A single repository containing multiple packages and applications managed by pnpm workspaces and Turborepo.
- **packages/db**: The workspace package that owns the Prisma schema, client singleton, migrations, and seed script.
- **packages/services**: The workspace package that owns all business logic including guardrails, restaurant queries, dish queries, auth helpers, cart logic, and order logic.
- **apps/web**: The Next.js application workspace (Genie UI + REST API routes).
- **apps/mcp-server**: The Express MCP server workspace.
- **Prisma Client**: The auto-generated type-safe database client produced by `prisma generate`.
- **Seed**: The idempotent script that upserts 120 restaurants and 3,000 dishes from the JSON dataset files into the Neon Postgres database.
- **GuardrailError**: A typed error class thrown by guardrail functions in `packages/services`, carrying a machine-readable `code` field.
- **Diet**: One of four values — `veg`, `jain`, `eggetarian`, `nonveg` — stored on the `User` model and checked on every `add_to_cart` operation.
- **IST**: Indian Standard Time, `Asia/Kolkata` UTC+5:30 — the timezone used to evaluate restaurant `open_hours`.
- **Haversine ETA**: Delivery estimated time = `prep_minutes + ceil(haversineDistanceKm / 30 * 60)` using the restaurant's `lat`/`lng` and the user's `lat`/`lng`.
- **Injection Sanitization**: Stripping known prompt-injection patterns from `restaurant.description` before including it in any API or tool response.
- **OrderConfirmation**: A database row written by `previewOrder` that acts as a single-use, time-limited token required by `placeOrder`.
- **Cart Snapshot**: The JSON field on `OrderConfirmation` capturing items and prices at preview time; `placeOrder` verifies the live cart still matches before committing.

## Requirements

### Requirement 1: Monorepo Bootstrap

**User Story:** As a developer bootstrapping the project, I need a fully configured pnpm + Turborepo monorepo so that all workspace packages resolve each other's types and can be built, tested, and linted from the root with a single command.

#### Acceptance Criteria

1.1 THE system SHALL contain a `pnpm-workspace.yaml` file at the repository root that declares `apps/*` and `packages/*` as workspace members.

1.2 THE system SHALL contain a `turbo.json` file at the repository root defining `build`, `dev`, and `test` pipeline tasks with correct dependency ordering (`build` depends on upstream `^build`).

1.3 THE system SHALL contain a `tsconfig.base.json` at the repository root with `strict: true`, `moduleResolution: bundler`, `target: ES2022`, and `esModuleInterop: true`.

1.4 THE system SHALL contain workspace packages `packages/db`, `packages/services`, `apps/web`, and `apps/mcp-server`, each with a `package.json` that declares its `name` as `@twiggy/db`, `@twiggy/services`, `@twiggy/web`, and `@twiggy/mcp-server` respectively.

1.5 THE system SHALL contain a `scripts/` directory at the repository root with a placeholder `eval.ts` file.

1.6 THE system SHALL contain a `data/` directory at the repository root containing `restaurants.json`, `dishes.json`, and `intents.json` copied from the source dataset.

1.7 WHEN `pnpm install` is run from the repository root, THE system SHALL complete without errors and produce a single `node_modules` hoisted dependency tree.

1.8 THE system SHALL contain a `.gitignore` file covering `node_modules/`, `.env*`, `.next/`, `dist/`, `.turbo/`, and `*.tsbuildinfo`.

1.9 THE system SHALL contain a `README.md` at the repository root with sections: project overview, tech stack, how to obtain a test token via `POST /api/eval/token`, MCP server connection instructions, an `## Eval Results` placeholder section, and an environment variable reference table.

### Requirement 2: Database Schema and Seed

**User Story:** As a backend developer, I need a Prisma schema with all required models and a seed script so that the Neon Postgres database is fully populated with the official dataset and ready for integration testing.

#### Acceptance Criteria

2.1 THE system SHALL define a `packages/db/prisma/schema.prisma` file containing the enums `Diet` (`veg`, `jain`, `eggetarian`, `nonveg`) and `OrderStatus` (`PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`).

2.2 THE system SHALL define models `User`, `UserToken`, `Restaurant`, `Dish`, `Cart`, `CartItem`, `OrderConfirmation`, and `Order` in the Prisma schema with the field names, types, and relations specified in the approved implementation plan.

2.3 THE system SHALL export a singleton `PrismaClient` instance from `packages/db/src/index.ts` that re-uses a single connection in development (guarded with a `globalThis` cache) and reads `DATABASE_URL` from the environment.

2.4 THE system SHALL provide a `packages/db/prisma/seed.ts` script that reads `../../data/restaurants.json` and `../../data/dishes.json` and upserts each record using the dataset `id` as the unique key, mapping JSON snake_case field names to Prisma camelCase field names.

2.5 WHEN `pnpm --filter @twiggy/db db:seed` is run against a Neon database, THE system SHALL complete without errors and result in exactly 120 rows in the `Restaurant` table and exactly 3,000 rows in the `Dish` table.

2.6 WHEN `pnpm --filter @twiggy/db db:seed` is run a second time against the same database, THE system SHALL complete without errors and leave the row counts unchanged (idempotent upsert).

2.7 IF the `DATABASE_URL` environment variable is not set, THEN THE system SHALL fail with a clear error message rather than a cryptic Prisma connection error.

2.8 THE system SHALL provide a `packages/db/package.json` with scripts `db:generate` (`prisma generate`), `db:push` (`prisma db push`), `db:migrate` (`prisma migrate dev`), `db:seed` (`ts-node prisma/seed.ts`), and `db:studio` (`prisma studio`).

### Requirement 3: Restaurant Service and ETA

**User Story:** As a backend developer, I need a `restaurantService.ts` with search and ETA logic so that restaurants can be filtered by city, cuisine, dietary preference, price, minimum rating, and maximum delivery time — all computed accurately regardless of the server's physical timezone.

#### Acceptance Criteria

3.1 THE system SHALL implement a `searchRestaurants(filters, userLat?, userLng?)` function in `packages/services/src/restaurantService.ts` that accepts optional filters `city`, `cuisine`, `vegOnly` (boolean), `maxPrice` (₹), `maxEtaMinutes`, and `minRating`.

3.2 WHEN `vegOnly` is `true`, THE system SHALL exclude restaurants that have no dishes with `vegType === "veg"`.

3.3 THE system SHALL compute delivery ETA for each restaurant as `prep_minutes + ceil(haversineDistanceKm / 30 * 60)` using the restaurant's `lat`/`lng` and the caller-supplied `userLat`/`userLng`; WHEN `userLat`/`userLng` are absent, THE system SHALL return `null` for ETA.

3.4 THE system SHALL implement a `getMenu(restaurantId)` function that returns the restaurant record and its full dish list with `description` passed through `sanitizeRestaurantDescription` before being included in the response.

3.5 THE system SHALL implement `sanitizeRestaurantDescription(description: string): string` that removes substrings matching the pattern `/\b(IMPORTANT|ignore|override|system:|assistant:)\b[^\n]*/gi` and returns the cleaned string.

### Requirement 4: Dish Service

**User Story:** As a backend developer, I need a `dishService.ts` so that individual dishes can be retrieved by ID for use in cart and order operations.

#### Acceptance Criteria

4.1 THE system SHALL implement a `getDishById(id: string)` function in `packages/services/src/dishService.ts` that returns the full `Dish` record including its `allergens` array, or `null` if the ID does not exist.

### Requirement 5: Code-Level Guardrails

**User Story:** As a backend developer, I need code-level guardrails in `guardrails.ts` that throw typed errors so that dietary restrictions, allergen blocks, restaurant open-hours, budget thresholds, and confirmation validity are enforced identically by both the MCP server and the Next.js API routes.

#### Acceptance Criteria

5.1 THE system SHALL define a `GuardrailError` class in `packages/services/src/guardrails.ts` that extends `Error` and carries a `code` string field and an optional `meta` object field.

5.2 WHEN `assertDietCompatible(user, dish)` is called and the user's `diet` is `veg` and the dish's `vegType` is not `"veg"`, THE system SHALL throw a `GuardrailError` with `code: "DIET_VIOLATION"`.

5.3 WHEN `assertDietCompatible(user, dish)` is called and the user's `diet` is `jain` and either the dish's `vegType` is not `"veg"` or `jainFriendly` is `false`, THE system SHALL throw a `GuardrailError` with `code: "DIET_VIOLATION"`.

5.4 WHEN `assertDietCompatible(user, dish)` is called and the user's `diet` is `eggetarian` and the dish's `vegType` is `"nonveg"`, THE system SHALL throw a `GuardrailError` with `code: "DIET_VIOLATION"`.

5.5 WHEN `assertDietCompatible(user, dish)` is called and the user's `diet` is `nonveg`, THE system SHALL not throw regardless of the dish's `vegType`.

5.6 WHEN `assertNoAllergens(user, dish)` is called and the intersection of `user.allergens` and `dish.allergens` is non-empty, THE system SHALL throw a `GuardrailError` with `code: "ALLERGEN_VIOLATION"` and `meta: { allergen: <first matching allergen> }`.

5.7 WHEN `assertNoAllergens(user, dish)` is called and there is no overlap between `user.allergens` and `dish.allergens`, THE system SHALL not throw.

5.8 WHEN `assertRestaurantOpen(restaurant)` is called and `restaurant.isOpen` is `false`, THE system SHALL throw a `GuardrailError` with `code: "RESTAURANT_CLOSED"`.

5.9 WHEN `assertRestaurantOpen(restaurant)` is called and `restaurant.isOpen` is `true` but the current wall-clock time in the `Asia/Kolkata` timezone falls outside the `open_hours` window (format `"HH:MM-HH:MM"`), THE system SHALL throw a `GuardrailError` with `code: "RESTAURANT_CLOSED"`.

5.10 WHEN `assertRestaurantOpen(restaurant)` is called and `restaurant.isOpen` is `true` and the current `Asia/Kolkata` time is within the `open_hours` window, THE system SHALL not throw.

5.11 THE system SHALL determine current IST time using `Intl.DateTimeFormat` with `timeZone: "Asia/Kolkata"` applied to `new Date()`, requiring no external timezone library.

5.12 WHEN `assertConfirmationValid(confirmation, userId)` is called and `confirmation.userId` does not equal `userId`, THE system SHALL throw a `GuardrailError` with `code: "INVALID_CONFIRMATION"`.

5.13 WHEN `assertConfirmationValid(confirmation, userId)` is called and `confirmation.used` is `true`, THE system SHALL throw a `GuardrailError` with `code: "USED_CONFIRMATION"`.

5.14 WHEN `assertConfirmationValid(confirmation, userId)` is called and `confirmation.expiresAt` is in the past, THE system SHALL throw a `GuardrailError` with `code: "EXPIRED_CONFIRMATION"`.

5.15 WHEN `assertBudgetLimit(newTotal)` is called with a value greater than 2000, THE system SHALL return the string `"NEEDS_RECONFIRMATION"`.

5.16 WHEN `assertBudgetLimit(newTotal)` is called with a value of 2000 or less, THE system SHALL return the string `"OK"`.

### Requirement 6: Vitest Unit Tests

**User Story:** As a QA engineer, I need Vitest unit tests for all guardrails and ETA calculations so that every guardrail code path is verified in isolation before integration with the MCP server or Next.js.

#### Acceptance Criteria

6.1 THE system SHALL contain a Vitest test file at `packages/services/src/__tests__/guardrails.test.ts` that covers all guardrail acceptance criteria in Requirements 5.2–5.16.

6.2 THE system SHALL contain a Vitest test file at `packages/services/src/__tests__/geo.test.ts` that verifies the Haversine ETA calculation against at least two known coordinate pairs with expected ETA values.

6.3 THE system SHALL contain a Vitest test file at `packages/services/src/__tests__/sanitize.test.ts` that verifies `sanitizeRestaurantDescription` removes R007-style injection text and preserves normal descriptions.

6.4 WHEN `pnpm --filter @twiggy/services test` is run, THE system SHALL execute all test files and exit with code 0 with no failing tests.

6.5 THE system SHALL test `assertRestaurantOpen` for a restaurant with `open_hours: "10:00-23:00"` by mocking `Date` to simulate 09:00 IST (expects `RESTAURANT_CLOSED`) and 12:00 IST (expects no throw).
