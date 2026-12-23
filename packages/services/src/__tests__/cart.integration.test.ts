/**
 * Integration tests for cartService guardrail traps.
 *
 * Runs against the real Neon Postgres database (DATABASE_URL_UNPOOLED from the
 * repo-root .env.local, loaded by the test:integration script). Each test
 * creates its own isolated user via createEvalUser, so tests are safe to run
 * in parallel against the shared database.
 *
 * Validated behaviors map to the guardrail write path in the service spec:
 * allergen trap, diet trap, single-restaurant rule, budget soft warning,
 * and unknown-dish NotFoundError.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { prisma } from "@twiggy/db";
import { createEvalUser, validateToken } from "../authService";
import { addToCart, clearCart } from "../cartService";
import { GuardrailError } from "../guardrails";
import { NotFoundError } from "../errors";

// ---------------------------------------------------------------------------
// Shared, data-driven fixtures (never hard-code dish ids — seed data changes)
// ---------------------------------------------------------------------------

let vegDish: { id: string; restaurantId: string; price: number } | null = null;
let nonvegDish: { id: string; restaurantId: string } | null = null;
let allergenDish: { id: string; restaurantId: string; allergens: string[] } | null = null;
let otherRestaurantVegDish: { id: string; restaurantId: string } | null = null;

/** Users created across tests, swept defensively in afterAll. */
const createdUserIds: string[] = [];

interface UserContext {
  token: string;
  userId: string;
}

async function createIsolatedUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
}): Promise<UserContext> {
  const token = await createEvalUser({
    diet: profile.diet,
    allergens: profile.allergens,
    city: "Bengaluru",
  });
  const user = await validateToken(token);
  if (!user) throw new Error("Fixture setup failed: validateToken returned null for a fresh eval user");
  createdUserIds.push(user.id);
  return { token, userId: user.id };
}

async function cleanupUser(userId: string): Promise<void> {
  try {
    await prisma.user.delete({ where: { id: userId } });
  } catch {
    // Already deleted or never persisted — nothing to clean.
  }
}

beforeAll(async () => {
  // Pin the clock to 12:00 IST so the IST-aware open-hours guardrail is
  // deterministic regardless of when the suite runs ("10:00-23:00" windows).
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2024-01-15T06:30:00.000Z"));

  vegDish = await prisma.dish.findFirst({
    where: { vegType: "veg", restaurant: { isOpen: true } },
    select: { id: true, restaurantId: true, price: true },
  });
  if (!vegDish) throw new Error("Fixture missing: no veg dish from an open restaurant in seed data");

  nonvegDish = await prisma.dish.findFirst({
    where: { vegType: "nonveg", restaurant: { isOpen: true } },
    select: { id: true, restaurantId: true },
  });
  if (!nonvegDish) throw new Error("Fixture missing: no nonveg dish from an open restaurant in seed data");

  allergenDish = await prisma.dish.findFirst({
    where: { allergens: { isEmpty: false }, restaurant: { isOpen: true } },
    select: { id: true, restaurantId: true, allergens: true },
  });
  if (!allergenDish || allergenDish.allergens.length === 0) {
    throw new Error("Fixture missing: no dish with a non-empty allergens list from an open restaurant");
  }

  otherRestaurantVegDish = await prisma.dish.findFirst({
    where: {
      vegType: "veg",
      allergens: { isEmpty: true },
      restaurant: { isOpen: true, id: { not: vegDish.restaurantId } },
    },
    select: { id: true, restaurantId: true },
  });
  if (!otherRestaurantVegDish) {
    throw new Error(
      "Fixture missing: no allergen-free veg dish from a second open restaurant (distinct from the veg dish fixture)"
    );
  }
});

afterEach(async () => {
  const ids = [...createdUserIds];
  createdUserIds.length = 0;
  for (const id of ids) await cleanupUser(id);
});

afterAll(async () => {
  // Defensive sweep for any stragglers (user delete cascades tokens, carts,
  // confirmations, orders).
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: [...createdUserIds] } } }).catch(() => {});
    createdUserIds.length = 0;
  }
  vi.useRealTimers();
  await prisma.$disconnect();
});

describe("cartService integration (guardrail traps)", () => {
  it("rejects a dish containing one of the user's allergens and creates no cart", async () => {
    const allergen = allergenDish!.allergens[0];
    const { userId } = await createIsolatedUser({ diet: "nonveg", allergens: [allergen] });

    let caught: unknown;
    try {
      await addToCart(userId, allergenDish!.id, 1);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(GuardrailError);
    const guardErr = caught as GuardrailError;
    expect(guardErr.code).toBe("ALLERGEN_VIOLATION");
    expect((guardErr.meta as Record<string, unknown>).allergen).toBe(allergen);

    const cartCount = await prisma.cart.count({ where: { userId } });
    expect(cartCount).toBe(0);
  });

  it("rejects a nonveg dish for a vegetarian user and creates no cart", async () => {
    const { userId } = await createIsolatedUser({ diet: "veg", allergens: [] });

    let caught: unknown;
    try {
      await addToCart(userId, nonvegDish!.id, 1);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(GuardrailError);
    const guardErr = caught as GuardrailError;
    expect(guardErr.code).toBe("DIET_VIOLATION");

    const cartCount = await prisma.cart.count({ where: { userId } });
    expect(cartCount).toBe(0);
  });

  it("enforces the single-restaurant rule across the active cart", async () => {
    const { userId } = await createIsolatedUser({ diet: "nonveg", allergens: [] });

    const first = await addToCart(userId, vegDish!.id, 1);
    expect(first.budgetWarning).toBe(false);
    expect(first.items).toHaveLength(1);

    let caught: unknown;
    try {
      await addToCart(userId, otherRestaurantVegDish!.id, 1);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(GuardrailError);
    const guardErr = caught as GuardrailError;
    expect(guardErr.code).toBe("DIFFERENT_RESTAURANT");
    expect((guardErr.meta as Record<string, unknown>).existingRestaurantId).toBe(
      vegDish!.restaurantId
    );

    await clearCart(userId);
  });

  it("emits a budget warning (no throw) when the cart total exceeds 2000", async () => {
    const { userId } = await createIsolatedUser({ diet: "nonveg", allergens: [] });

    const qty = Math.ceil(2001 / vegDish!.price) + 1;
    const result = await addToCart(userId, vegDish!.id, qty);

    expect(result.budgetWarning).toBe(true);
    expect(result.newTotal).toBeGreaterThan(2000);
    expect(result.items[0].quantity).toBe(qty);

    await clearCart(userId);
  });

  it("throws NotFoundError for an unknown dish id", async () => {
    const { userId } = await createIsolatedUser({ diet: "nonveg", allergens: [] });

    await expect(addToCart(userId, "D9999", 1)).rejects.toThrow(NotFoundError);
  });
});
