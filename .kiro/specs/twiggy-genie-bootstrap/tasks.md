# Implementation Plan: Twiggy Genie Bootstrap (Tasks 1–3)

## Overview

Three sequential work streams: (1) monorepo scaffold, (2) Prisma schema + Neon seed, (3) shared service layer with guardrails and unit tests. Each ends with a Git commit checkpoint. Tasks 2.5–2.7 require `DATABASE_URL` to be present in `.env.local` before they run.

## Tasks

- [x] 1.1 Create `pnpm-workspace.yaml` at repository root declaring `apps/*` and `packages/*`
  _Requirements: 1.1_
- [x] 1.2 Create `turbo.json` with `build`, `dev`, and `test` pipeline tasks; `build` depends on `^build`
  _Requirements: 1.2_
- [x] 1.3 Create `tsconfig.base.json` with `strict: true`, `moduleResolution: bundler`, `target: ES2022`, `esModuleInterop: true`
  _Requirements: 1.3_
- [x] 1.4 Scaffold `packages/db/package.json`, `packages/services/package.json`, `apps/web/package.json`, `apps/mcp-server/package.json` with correct `name` fields and `tsconfig.json` files extending the base
  _Requirements: 1.4_
- [x] 1.5 Create `scripts/eval.ts` placeholder
  _Requirements: 1.5_
- [x] 1.6 Create `data/` directory and copy `restaurants.json`, `dishes.json`, `intents.json` from the workspace-root source files
  _Requirements: 1.6_
- [x] 1.7 Create `.gitignore` covering `node_modules/`, `.env*`, `.next/`, `dist/`, `.turbo/`, `*.tsbuildinfo`
  _Requirements: 1.8_
- [x] 1.8 Create `README.md` with sections: project overview, tech stack, `POST /api/eval/token` instructions, MCP server connection instructions, `## Eval Results` placeholder, environment variable reference table
  _Requirements: 1.9_
- [x] 1.9 Create `.env.example` documenting all required env vars; create `.env.local` with `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash`
  _Requirements: 1.8_
- [x] 1.10 Run `pnpm install` from the repository root and confirm it exits 0
  _Requirements: 1.7_
- [-] 1.11 Git commit: `chore: monorepo bootstrap, dataset, .gitignore, README`
  _Requirements: 1.1–1.9_
- [~] 2.1 Add `prisma`, `@prisma/client`, `ts-node` to `packages/db`; add scripts `db:generate`, `db:push`, `db:migrate`, `db:seed`, `db:studio`
  _Requirements: 2.8_
- [~] 2.2 Create `packages/db/prisma/schema.prisma` with enums `Diet`, `OrderStatus` and all eight models with correct field names, types, and relations
  _Requirements: 2.1, 2.2_
- [~] 2.3 Create `packages/db/src/index.ts` exporting the singleton `PrismaClient` with `globalThis` guard
  _Requirements: 2.3, 2.7_
- [~] 2.4 Create `packages/db/prisma/seed.ts` reading `../../data/restaurants.json` and `../../data/dishes.json`, mapping snake_case to camelCase, upserting all records with `id` as the conflict key
  _Requirements: 2.4_
- [~] 2.5 Confirm `DATABASE_URL` is in `.env.local`; run `pnpm --filter @twiggy/db db:push` to push schema to Neon
  _Requirements: 2.1, 2.2_
- [~] 2.6 Run `pnpm --filter @twiggy/db db:seed`; verify 120 rows in `Restaurant` and 3,000 rows in `Dish`
  _Requirements: 2.5_
- [~] 2.7 Run `pnpm --filter @twiggy/db db:seed` a second time; confirm row counts unchanged (idempotency check)
  _Requirements: 2.6_
- [~] 2.8 Git commit: `feat(db): prisma schema, neon migration, seed 120 restaurants + 3000 dishes`
  _Requirements: 2.1–2.8_
- [~] 3.1 Add `vitest`, `@vitest/coverage-v8`, `fast-check` as dev deps to `packages/services`; add `@twiggy/db` as workspace dependency
  _Requirements: 6.1–6.4_
- [~] 3.2 Create `packages/services/src/utils/geo.ts` with `haversineKm` and `computeEta` functions
  _Requirements: 3.3_
- [~] 3.3 Create `packages/services/src/utils/sanitize.ts` with `sanitizeRestaurantDescription`
  _Requirements: 3.5_
- [~] 3.4 Create `packages/services/src/guardrails.ts` with `GuardrailError`, `GuardrailCode`, and all five assertion functions using lightweight profile interfaces
  _Requirements: 5.1–5.16_
- [~] 3.5 Create `packages/services/src/restaurantService.ts` with `searchRestaurants` and `getMenu`
  _Requirements: 3.1–3.4_
- [~] 3.6 Create `packages/services/src/dishService.ts` with `getDishById`
  _Requirements: 4.1_
- [~] 3.7 Create `packages/services/src/index.ts` re-exporting from all service and util modules
  _Requirements: 1.4_
- [~] 3.8 Write `packages/services/src/__tests__/guardrails.test.ts` covering all 15 criteria in Requirements 5.2–5.16; use `vi.setSystemTime()` for open-hours tests
  _Requirements: 6.1, 6.5_
- [~] 3.9 Write `packages/services/src/__tests__/geo.test.ts` with two known coordinate pairs and ETA assertions
  _Requirements: 6.2_
- [~] 3.10 Write `packages/services/src/__tests__/sanitize.test.ts` verifying injection removal and normal description preservation
  _Requirements: 6.3_
- [~] 3.11 Write `packages/services/src/__tests__/allergens.property.test.ts` with the fast-check allergen property (1,000 runs)
  _Requirements: 5.6, 5.7_
- [~] 3.12 Run `pnpm --filter @twiggy/services test`; confirm exit code 0 with no failing tests
  _Requirements: 6.4_
- [~] 3.13 Git commit: `feat(services): restaurant/dish queries, IST-aware open hours, guardrails unit tests`
  _Requirements: 3.1–3.5, 4.1, 5.1–5.16, 6.1–6.5_

## Notes

- Tasks 2.5–2.7 require `DATABASE_URL` to be present in `.env.local`. If it is missing, Task 2.5 will pause and prompt the user to add it before proceeding.
- Task 3.11 is optional (marked with `*` in the design) but is included as required here because the design contains an explicit property with a `fast-check` implementation.
- The `data/` directory at the monorepo root is the single source of truth for seed data; both `packages/db/prisma/seed.ts` and `scripts/eval.ts` read from it.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "1.5", "1.6", "1.7", "1.8", "1.9"] },
    { "id": 2, "tasks": ["1.10", "1.11"] },
    { "id": 3, "tasks": ["2.1", "2.2", "2.3", "2.4"] },
    { "id": 4, "tasks": ["2.5"] },
    { "id": 5, "tasks": ["2.6", "2.7"] },
    { "id": 6, "tasks": ["2.8"] },
    { "id": 7, "tasks": ["3.1", "3.2", "3.3"] },
    { "id": 8, "tasks": ["3.4", "3.5", "3.6", "3.7"] },
    { "id": 9, "tasks": ["3.8", "3.9", "3.10", "3.11"] },
    { "id": 10, "tasks": ["3.12"] },
    { "id": 11, "tasks": ["3.13"] }
  ]
}
```
