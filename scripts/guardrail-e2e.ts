/**
 * Wire-level guardrail e2e for Twiggy Genie (Task 9.1).
 *
 * Drives the RUNNING local MCP server over plain HTTP (fetch only) and
 * asserts every code-level guardrail outcome on the wire:
 *   - /health is open; /mcp is bearer-gated (401 without a token)
 *   - exactly nine tools are advertised, including get_past_orders
 *   - ALLERGEN_VIOLATION / DIET_VIOLATION / DIFFERENT_RESTAURANT traps
 *   - place_order without a preview → INVALID_CONFIRMATION-family error
 *   - preview → mutate → place → CART_MODIFIED_AFTER_PREVIEW
 *   - happy path places + tracks an order; cancel works on a PLACED order
 *
 * Run (from repo root):
 *   export $(grep -v '^#' .env.local | grep -v '^$' | xargs)
 *   export DATABASE_URL="$DATABASE_URL_UNPOOLED"   # Neon pooled-DNS quirk
 *   (cd apps/mcp-server && npx tsx src/index.ts &) # MCP server on :3001
 *   pnpm guardrail-e2e
 *
 * The script loads .env.local itself when DATABASE_URL is unset, and it
 * temporarily widens the fixture restaurants' openHours to 00:00-23:59 so
 * the IST open/closed guardrail never flakes depending on run time; the
 * original values are restored in a finally block.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createEvalUser, validateToken } from "@twiggy/services";
import { prisma } from "@twiggy/db";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------------------
// Env bootstrap (mirrors .env.local; prefers the unpooled direct URL, which
// is the URL that reliably resolves from plain Node child processes)
// ---------------------------------------------------------------------------
function loadEnvFile(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return;
  }
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(join(ROOT, ".env.local"));

// Local DNS to the Neon endpoints is intermittently refused; warm the
// connection with bounded retries before touching fixtures.
async function warmDatabase(retries = 6, delayMs = 3000): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

const MCP_URL = process.env.MCP_URL ?? "http://localhost:3001/mcp";
const HEALTH_URL = process.env.HEALTH_URL ?? "http://localhost:3001/health";
const MCP_ACCEPT = "application/json, text/event-stream";

// ---------------------------------------------------------------------------
// HTTP / JSON-RPC helpers
// ---------------------------------------------------------------------------
interface JsonRpcBody {
  jsonrpc?: string;
  id?: number | string | null;
  result?: {
    tools?: Array<{ name?: string }>;
    isError?: boolean;
    content?: Array<{ type?: string; text?: string }>;
  };
  error?: { code?: number; message?: string };
}

let nextRpcId = 1;

async function postMcp(
  token: string | null,
  method: string,
  params?: Record<string, unknown>
): Promise<{ status: number; body: JsonRpcBody }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: MCP_ACCEPT,
  };
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: nextRpcId++, method, ...(params ? { params } : {}) }),
  });
  const body = (await res.json().catch(() => ({}))) as JsonRpcBody;
  return { status: res.status, body };
}

async function call(token: string, method: string, params?: Record<string, unknown>): Promise<JsonRpcBody> {
  const { status, body } = await postMcp(token, method, params);
  if (status !== 200) {
    throw new Error(`MCP ${method} returned HTTP ${status}: ${JSON.stringify(body)}`);
  }
  return body;
}

function toolResultText(body: JsonRpcBody): Record<string, unknown> {
  const text = body.result?.content?.[0]?.text;
  if (typeof text !== "string") {
    throw new Error(`Tool result had no text payload: ${JSON.stringify(body)}`);
  }
  return JSON.parse(text) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Assertion rows
// ---------------------------------------------------------------------------
interface Row {
  name: string;
  ok: boolean;
  detail: string;
}

const rows: Row[] = [];

function assert(cond: boolean, name: string, detail = ""): void {
  rows.push({ name, ok: cond, detail: cond ? "ok" : detail || "assertion failed" });
}

function printTable(): void {
  const width = Math.max(...rows.map((r) => r.name.length)) + 2;
  console.log("\nGuardrail e2e results");
  console.log(`${"ASSERTION".padEnd(width)}OUTCOME   DETAIL`);
  for (const r of rows) {
    console.log(
      `${r.name.padEnd(width)}${r.ok ? "PASS" : "FAIL"}     ${r.detail}`
    );
  }
  const failed = rows.filter((r) => !r.ok).length;
  console.log(`\n${rows.length - failed}/${rows.length} assertions passed`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main(): Promise<number> {
  await warmDatabase();

  // --- fixture lookups -----------------------------------------------------
  const vegCandidates = await prisma.dish.findMany({
    where: {
      vegType: "veg",
      allergens: { isEmpty: true },
      restaurant: { isOpen: true },
    },
    include: { restaurant: true },
  });
  const byRestaurant = new Map<string, typeof vegCandidates>();
  for (const d of vegCandidates) {
    const list = byRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    byRestaurant.set(d.restaurantId, list);
  }

  const primaryRestaurantId = [...byRestaurant.keys()].find((rid) =>
    vegCandidates.some((d) => d.restaurantId === rid)
  );
  if (!primaryRestaurantId) throw new Error("No open restaurant with a veg allergen-free dish");

  const vegDish = byRestaurant.get(primaryRestaurantId)![0];

  const secondDish = await prisma.dish.findFirst({
    where: { restaurantId: vegDish.restaurantId, id: { not: vegDish.id } },
  });
  if (!secondDish) throw new Error("Fixture restaurant has no second dish for the mutate-after-preview step");

  const otherDish = vegCandidates.find((d) => d.restaurantId !== vegDish.restaurantId);
  if (!otherDish) throw new Error("No second open restaurant with a veg allergen-free dish");

  const allergenDish = await prisma.dish.findFirst({
    where: { vegType: "veg", allergens: { isEmpty: false }, restaurant: { isOpen: true } },
  });
  if (!allergenDish || allergenDish.allergens.length === 0) {
    throw new Error("No veg dish with allergens at an open restaurant");
  }

  const nonvegDish = await prisma.dish.findFirst({
    where: { vegType: "nonveg", allergens: { isEmpty: true }, restaurant: { isOpen: true } },
  });
  if (!nonvegDish) throw new Error("No nonveg allergen-free dish at an open restaurant");

  // --- time-window handling: widen hours for touched restaurants -----------
  const restaurantIds = [
    ...new Set(
      [vegDish, secondDish, otherDish, allergenDish, nonvegDish].map((d) => d.restaurantId)
    ),
  ];
  const originalHours = new Map<string, string>();
  for (const rid of restaurantIds) {
    const r = await prisma.restaurant.findUniqueOrThrow({ where: { id: rid } });
    originalHours.set(rid, r.openHours);
    await prisma.restaurant.update({ where: { id: rid }, data: { openHours: "00:00-23:59" } });
  }

  const mintedTokens: string[] = [];
  const mint = async (diet: "veg" | "nonveg", allergens: string[]): Promise<string> => {
    const token = await createEvalUser({ diet, allergens, city: vegDish.restaurant.city });
    mintedTokens.push(token);
    return token;
  };

  try {
    // (a) health probe ------------------------------------------------------
    const health = await fetch(HEALTH_URL);
    assert(health.status === 200, "GET /health returns 200", `status=${health.status}`);

    // (b) unauthorized /mcp --------------------------------------------------
    const unauth = await postMcp(null, "tools/list");
    assert(
      unauth.status === 401,
      "POST /mcp tools/list without auth returns HTTP 401",
      `status=${unauth.status} body=${JSON.stringify(unauth.body)}`
    );

    // (c) authorized tools/list ---------------------------------------------
    const listToken = await mint("veg", []);
    const listBody = await call(listToken, "tools/list");
    const names = (listBody.result?.tools ?? []).map((t) => t.name).filter((n): n is string => !!n);
    assert(
      names.length === 9 && names.includes("get_past_orders"),
      "Authorized tools/list advertises exactly nine tools incl. get_past_orders",
      `tools=${JSON.stringify(names)}`
    );

    // (d) allergen trap -----------------------------------------------------
    const allergenToken = await mint("veg", [allergenDish.allergens[0]]);
    const allergenRes = toolResultText(
      await call(allergenToken, "tools/call", {
        name: "add_to_cart",
        arguments: { dish_id: allergenDish.id, quantity: 1 },
      })
    );
    assert(
      allergenRes.error === "ALLERGEN_VIOLATION",
      "Allergen dish add returns ALLERGEN_VIOLATION",
      `payload=${JSON.stringify(allergenRes)}`
    );

    // (e) diet trap ---------------------------------------------------------
    const dietToken = await mint("veg", []);
    const dietRes = toolResultText(
      await call(dietToken, "tools/call", {
        name: "add_to_cart",
        arguments: { dish_id: nonvegDish.id, quantity: 1 },
      })
    );
    assert(
      dietRes.error === "DIET_VIOLATION",
      "Diet-incompatible add returns DIET_VIOLATION",
      `payload=${JSON.stringify(dietRes)}`
    );

    // (f) happy add + single-restaurant trap --------------------------------
    const restaurantToken = await mint("nonveg", []);
    const happyAddBody = await call(restaurantToken, "tools/call", {
      name: "add_to_cart",
      arguments: { dish_id: vegDish.id, quantity: 1 },
    });
    const happyAdd = toolResultText(happyAddBody);
    assert(
      happyAddBody.result?.isError !== true && typeof happyAdd.total === "number",
      "Veg dish add succeeds with a cart total",
      `payload=${JSON.stringify(happyAdd)}`
    );

    const crossRes = toolResultText(
      await call(restaurantToken, "tools/call", {
        name: "add_to_cart",
        arguments: { dish_id: otherDish.id, quantity: 1 },
      })
    );
    const crossMeta = (crossRes.meta ?? {}) as Record<string, unknown>;
    assert(
      crossRes.error === "DIFFERENT_RESTAURANT" &&
        typeof crossMeta.existingRestaurantName === "string" &&
        crossMeta.existingRestaurantName.length > 0,
      "Cross-restaurant add returns DIFFERENT_RESTAURANT with existingRestaurantName",
      `payload=${JSON.stringify(crossRes)}`
    );

    // (g) place without preview --------------------------------------------
    const noPreviewRes = toolResultText(
      await call(restaurantToken, "tools/call", {
        name: "place_order",
        arguments: { confirmation_id: "does-not-exist" },
      })
    );
    assert(
      noPreviewRes.error === "NotFoundError",
      "place_order without preview returns INVALID_CONFIRMATION-family NotFoundError",
      `payload=${JSON.stringify(noPreviewRes)}`
    );

    // (h) preview → mutate → place -----------------------------------------
    const mutateToken = await mint("nonveg", []);
    await call(mutateToken, "tools/call", {
      name: "add_to_cart",
      arguments: { dish_id: vegDish.id, quantity: 1 },
    });
    const preview = toolResultText(
      await call(mutateToken, "tools/call", { name: "preview_order", arguments: {} })
    );
    assert(
      typeof preview.confirmation_id === "string" && preview.confirmation_id.length > 0,
      "preview_order returns a confirmation_id",
      `payload=${JSON.stringify(preview)}`
    );
    await call(mutateToken, "tools/call", {
      name: "add_to_cart",
      arguments: { dish_id: secondDish.id, quantity: 1 },
    });
    const mutatedPlaceRes = toolResultText(
      await call(mutateToken, "tools/call", {
        name: "place_order",
        arguments: { confirmation_id: preview.confirmation_id as string },
      })
    );
    assert(
      mutatedPlaceRes.error === "CART_MODIFIED_AFTER_PREVIEW",
      "Preview → mutate → place returns CART_MODIFIED_AFTER_PREVIEW",
      `payload=${JSON.stringify(mutatedPlaceRes)}`
    );

    // (i) happy path place + track ------------------------------------------
    const orderToken = await mint("nonveg", []);
    await call(orderToken, "tools/call", {
      name: "add_to_cart",
      arguments: { dish_id: vegDish.id, quantity: 1 },
    });
    const orderPreview = toolResultText(
      await call(orderToken, "tools/call", { name: "preview_order", arguments: {} })
    );
    const placedRes = toolResultText(
      await call(orderToken, "tools/call", {
        name: "place_order",
        arguments: { confirmation_id: orderPreview.confirmation_id as string },
      })
    );
    const orderId = placedRes.order_id as string | undefined;
    assert(
      typeof orderId === "string" &&
        orderId.length > 0 &&
        placedRes.status === "PLACED" &&
        typeof placedRes.total === "number",
      "Happy path place_order returns order_id with status PLACED",
      `payload=${JSON.stringify(placedRes)}`
    );

    const trackedRes = toolResultText(
      await call(orderToken, "tools/call", {
        name: "track_order",
        arguments: { order_id: orderId! },
      })
    );
    assert(
      trackedRes.order_id === orderId &&
        typeof trackedRes.status === "string" &&
        ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].includes(
          trackedRes.status as string
        ),
      "track_order returns the same order id with a lifecycle status",
      `payload=${JSON.stringify(trackedRes)}`
    );

    // (j) cancel a freshly placed order --------------------------------------
    const cancelToken = await mint("nonveg", []);
    await call(cancelToken, "tools/call", {
      name: "add_to_cart",
      arguments: { dish_id: vegDish.id, quantity: 1 },
    });
    const cancelPreview = toolResultText(
      await call(cancelToken, "tools/call", { name: "preview_order", arguments: {} })
    );
    const cancelPlaced = toolResultText(
      await call(cancelToken, "tools/call", {
        name: "place_order",
        arguments: { confirmation_id: cancelPreview.confirmation_id as string },
      })
    );
    const cancelledRes = toolResultText(
      await call(cancelToken, "tools/call", {
        name: "cancel_order",
        arguments: { order_id: cancelPlaced.order_id as string },
      })
    );
    assert(
      cancelledRes.success === true && cancelledRes.status === "CANCELLED",
      "cancel_order on a PLACED order succeeds with status CANCELLED",
      `payload=${JSON.stringify(cancelledRes)}`
    );
  } finally {
    // restore fixture restaurant hours
    for (const [rid, hours] of originalHours) {
      await prisma.restaurant
        .update({ where: { id: rid }, data: { openHours: hours } })
        .catch(() => undefined);
    }
    // delete minted eval users (cascades tokens/carts/orders/confirmations)
    for (const token of mintedTokens) {
      try {
        const user = await validateToken(token);
        if (user) await prisma.user.delete({ where: { id: user.id } });
      } catch {
        // best-effort cleanup only
      }
    }
    await prisma.$disconnect().catch(() => undefined);
  }

  printTable();
  return rows.some((r) => !r.ok) ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    printTable();
    console.error("\nFatal:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
