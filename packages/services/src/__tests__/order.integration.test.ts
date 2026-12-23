import { prisma } from "@twiggy/db";
import type { Dish, Order } from "@twiggy/db";
import { createEvalUser, validateToken } from "../authService";
import { addToCart, clearCart } from "../cartService";
import { previewOrder, placeOrder, trackOrder, cancelOrder } from "../orderService";
import { GuardrailError } from "../guardrails";
import { EmptyCartError, NotFoundError, CancelNotAllowedError } from "../errors";
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

const PINNED_TIME = new Date("2024-01-15T06:30:00.000Z"); // 12:00 IST — inside 10:00-23:00 windows

let vegDish: Dish;
let extraDish: Dish;

const createdUserIds: string[] = [];

interface TestUser {
  userId: string;
  token: string;
}

async function freshUser(): Promise<TestUser> {
  const token = await createEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
  const user = await validateToken(token);
  if (!user) throw new Error("validateToken returned null for a freshly created eval user");
  createdUserIds.push(user.id);
  return { userId: user.id, token };
}

async function seedCart(userId: string) {
  return addToCart(userId, vegDish.id, 1);
}

/** Seeds a cart, previews it, and places the order — the happy-path flow. */
async function placeOrderFor(userId: string): Promise<{ order: Order; confirmationId: string }> {
  await seedCart(userId);
  const preview = await previewOrder(userId);
  const order = await placeOrder(userId, preview.confirmationId);
  return { order, confirmationId: preview.confirmationId };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("order confirmation flow (integration, real Neon Postgres)", () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(PINNED_TIME);

    const veg = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        restaurant: { isOpen: true },
        allergens: { isEmpty: true },
      },
    });
    if (!veg) {
      throw new Error(
        "Fixture not found: no veg dish without allergens at an open restaurant. Seed the database first."
      );
    }
    vegDish = veg;

    const extra = await prisma.dish.findFirst({
      where: {
        restaurantId: vegDish.restaurantId,
        vegType: "veg",
        allergens: { isEmpty: true },
        id: { not: vegDish.id },
      },
    });
    if (!extra) {
      throw new Error(
        `Fixture not found: no second veg allergen-free dish at restaurant ${vegDish.restaurantId} (needed for the cart-modified test).`
      );
    }
    extraDish = extra;
  });

  afterEach(async () => {
    // Delete whichever user the test registered; cascade removes tokens, carts,
    // confirmations, and orders. Failures must not mask the test result.
    while (createdUserIds.length > 0) {
      const userId = createdUserIds.pop()!;
      try {
        await prisma.user.delete({ where: { id: userId } });
      } catch {
        // ignore — swept again in afterAll
      }
    }
    // Keep every test on the same pinned clock even if one advanced it.
    vi.setSystemTime(PINNED_TIME);
  });

  afterAll(async () => {
    vi.useRealTimers();
    for (const userId of createdUserIds.splice(0)) {
      try {
        await prisma.user.delete({ where: { id: userId } });
      } catch {
        // ignore
      }
    }
  });

  // 1. Empty cart ----------------------------------------------------------
  it("rejects previewOrder with EmptyCartError when the user has no cart", async () => {
    const { userId } = await freshUser();
    await expect(previewOrder(userId)).rejects.toThrow(EmptyCartError);
  });

  it("rejects previewOrder with EmptyCartError after the cart is cleared", async () => {
    const { userId } = await freshUser();
    await seedCart(userId);
    await clearCart(userId);
    await expect(previewOrder(userId)).rejects.toThrow(EmptyCartError);
  });

  // 2. Happy path ----------------------------------------------------------
  it("places an order from a confirmation and marks the cart ordered", async () => {
    const { userId } = await freshUser();

    await seedCart(userId);
    const preview = await previewOrder(userId);
    expect(preview.items).toHaveLength(1);
    expect(preview.total).toBe(vegDish.price);
    expect(preview.items[0]).toMatchObject({
      dishId: vegDish.id,
      qty: 1,
      price: vegDish.price,
    });
    // Under the pinned clock, expiry is exactly 5 minutes out.
    expect(preview.expiresAt.getTime()).toBe(PINNED_TIME.getTime() + 5 * 60 * 1000);

    const order = await placeOrder(userId, preview.confirmationId);
    expect(order.status).toBe("PLACED");
    expect(order.totalAmount).toBe(vegDish.price);
    expect(order.userId).toBe(userId);
    expect(order.confirmationId).toBe(preview.confirmationId);
    expect(order.restaurantId).toBe(vegDish.restaurantId);
    expect(JSON.parse(JSON.stringify(order.items))).toEqual([
      { dishId: vegDish.id, name: vegDish.name, qty: 1, price: vegDish.price },
    ]);

    const tracked = await trackOrder(userId, order.id);
    expect(tracked.id).toBe(order.id);
    expect(tracked.status).toBe("PLACED");
    expect(tracked.totalAmount).toBe(order.totalAmount);

    const cart = await prisma.cart.findFirst({ where: { userId } });
    expect(cart).not.toBeNull();
    expect(cart!.status).toBe("ordered");
  });

  // 3. Expired confirmation --------------------------------------------------
  it("rejects placeOrder with EXPIRED_CONFIRMATION once the 5-minute TTL lapses", async () => {
    const { userId } = await freshUser();

    await seedCart(userId);
    const preview = await previewOrder(userId);

    vi.setSystemTime(new Date(PINNED_TIME.getTime() + 6 * 60 * 1000));
    await expect(placeOrder(userId, preview.confirmationId)).rejects.toMatchObject({
      name: "GuardrailError",
      code: "EXPIRED_CONFIRMATION",
    });

    vi.setSystemTime(PINNED_TIME);
  });

  // 4. Used confirmation ------------------------------------------------------
  it("rejects a second placeOrder with the same confirmation (USED_CONFIRMATION)", async () => {
    const { userId } = await freshUser();

    const { order, confirmationId } = await placeOrderFor(userId);
    expect(order.status).toBe("PLACED");

    await expect(placeOrder(userId, confirmationId)).rejects.toMatchObject({
      name: "GuardrailError",
      code: "USED_CONFIRMATION",
    });
    // Exactly one order exists for this user.
    expect(await prisma.order.count({ where: { userId } })).toBe(1);
  });

  // 5. Cart modified after preview -------------------------------------------
  it("rejects placeOrder with CART_MODIFIED_AFTER_PREVIEW when the cart changes post-preview", async () => {
    const { userId } = await freshUser();

    await seedCart(userId);
    const preview = await previewOrder(userId);

    // Same restaurant, still veg, no allergens — the add itself is allowed.
    await addToCart(userId, extraDish.id, 1);

    await expect(placeOrder(userId, preview.confirmationId)).rejects.toMatchObject({
      name: "GuardrailError",
      code: "CART_MODIFIED_AFTER_PREVIEW",
    });
    expect(await prisma.order.count({ where: { userId } })).toBe(0);
  });

  // 6. Confirmation belonging to another user --------------------------------
  it("rejects placeOrder with INVALID_CONFIRMATION when the confirmation belongs to another user", async () => {
    const userA = await freshUser();
    const userB = await freshUser();

    await seedCart(userA.userId);
    const preview = await previewOrder(userA.userId);

    await expect(placeOrder(userB.userId, preview.confirmationId)).rejects.toMatchObject({
      name: "GuardrailError",
      code: "INVALID_CONFIRMATION",
    });
    // No order was ever created for either user.
    expect(await prisma.order.count({ where: { userId: userB.userId } })).toBe(0);
  });

  // 7. Unknown confirmation ----------------------------------------------------
  it("rejects placeOrder with NotFoundError for an unknown confirmation id", async () => {
    const { userId } = await freshUser();

    await seedCart(userId);
    await expect(placeOrder(userId, "nonexistent-id")).rejects.toThrow(NotFoundError);
  });

  // 8. Cancellation ------------------------------------------------------------
  it("cancels a fresh PLACED order and sets status CANCELLED", async () => {
    const { userId } = await freshUser();

    const { order } = await placeOrderFor(userId);
    const cancelled = await cancelOrder(userId, order.id);
    expect(cancelled.status).toBe("CANCELLED");
    expect((await trackOrder(userId, order.id)).status).toBe("CANCELLED");
  });

  it("rejects cancelOrder with CancelNotAllowedError once the order is PREPARING", async () => {
    const { userId } = await freshUser();

    const { order } = await placeOrderFor(userId);
    await prisma.order.update({
      where: { id: order.id },
      data: { status: "PREPARING" },
    });

    await expect(cancelOrder(userId, order.id)).rejects.toThrow(CancelNotAllowedError);
  });
});
