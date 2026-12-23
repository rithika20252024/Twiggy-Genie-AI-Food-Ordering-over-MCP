import { prisma } from "@twiggy/db";
import type { Cart, Dish } from "@twiggy/db";
import {
  assertDietCompatible,
  assertNoAllergens,
  assertRestaurantOpen,
  assertBudgetLimit,
  GuardrailError,
} from "./guardrails";
import { NotFoundError } from "./errors";

export type { Cart, Dish };

export interface CartItem {
  dish: Dish;
  quantity: number;
}

export interface CartResult {
  cart: Cart;
  items: CartItem[];
  total: number;
  budgetWarning: boolean;
  newTotal: number;
}

function computeTotal(items: CartItem[]): number {
  return items.reduce((sum, { dish, quantity }) => sum + dish.price * quantity, 0);
}

/**
 * Returns the user's active cart with all items and dish details, or null.
 */
export async function getActiveCart(userId: string): Promise<CartResult | null> {
  const cart = await prisma.cart.findFirst({
    where: { userId, status: "active" },
    include: {
      items: { include: { dish: true }, orderBy: { dish: { name: "asc" } } },
    },
  });
  if (!cart) return null;

  const items: CartItem[] = cart.items.map((ci) => ({
    dish: ci.dish,
    quantity: ci.quantity,
  }));
  const total = computeTotal(items);
  return { cart, items, total, budgetWarning: false, newTotal: total };
}

export { getActiveCart as getCartWithItems };

/**
 * Adds a dish to the user's active cart after running all guardrails.
 *
 * Guardrail order:
 *   1. assertDietCompatible   — DIET_VIOLATION
 *   2. assertNoAllergens      — ALLERGEN_VIOLATION
 *   3. assertRestaurantOpen   — RESTAURANT_CLOSED
 *   4. Single-restaurant rule — DIFFERENT_RESTAURANT
 *   5. assertBudgetLimit      — returns budgetWarning (not a throw)
 */
export async function addToCart(
  userId: string,
  dishId: string,
  quantity: number
): Promise<CartResult> {
  // Load dish with its restaurant
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });
  if (!dish) throw new NotFoundError("Dish", dishId);

  // Load user for guardrail checks
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  // 1. Diet check
  assertDietCompatible(user, dish);

  // 2. Allergen check
  assertNoAllergens(user, dish);

  // 3. Restaurant open check (IST-aware)
  assertRestaurantOpen(dish.restaurant);

  // 4. Single-restaurant rule
  const existingCart = await prisma.cart.findFirst({
    where: { userId, status: "active" },
    include: { items: { include: { dish: true } } },
  });

  if (existingCart && existingCart.restaurantId !== dish.restaurantId) {
    throw new GuardrailError("DIFFERENT_RESTAURANT", {
      existingRestaurantId: existingCart.restaurantId,
      newRestaurantId: dish.restaurantId,
      newDishId: dishId,
    });
  }

  // Create cart if it doesn't exist
  let cart = existingCart
    ? await prisma.cart.findUniqueOrThrow({ where: { id: existingCart.id } })
    : await prisma.cart.create({
        data: { userId, restaurantId: dish.restaurantId },
      });

  // Upsert CartItem — add quantity to existing, or create new
  const existing = existingCart?.items.find((i) => i.dishId === dishId);
  if (existing) {
    await prisma.cartItem.update({
      where: { id: existing.id },
      data: { quantity: existing.quantity + quantity },
    });
  } else {
    await prisma.cartItem.create({ data: { cartId: cart.id, dishId, quantity } });
  }

  // Reload fresh cart with all items
  const updatedCart = await prisma.cart.findUniqueOrThrow({
    where: { id: cart.id },
    include: { items: { include: { dish: true }, orderBy: { dish: { name: "asc" } } } },
  });

  const items: CartItem[] = updatedCart.items.map((ci) => ({
    dish: ci.dish,
    quantity: ci.quantity,
  }));
  const newTotal = computeTotal(items);

  // 5. Budget check (soft — returns warning, does not throw)
  const budgetResult = assertBudgetLimit(newTotal);

  return {
    cart: updatedCart,
    items,
    total: newTotal,
    budgetWarning: budgetResult === "NEEDS_RECONFIRMATION",
    newTotal,
  };
}

/**
 * Removes a single dish from the active cart. No-op if not found.
 */
export async function removeFromCart(userId: string, dishId: string): Promise<void> {
  const cart = await prisma.cart.findFirst({ where: { userId, status: "active" } });
  if (!cart) return;
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id, dishId } });
}

/**
 * Clears all items and deletes the active cart.
 */
export async function clearCart(userId: string): Promise<void> {
  const cart = await prisma.cart.findFirst({ where: { userId, status: "active" } });
  if (!cart) return;
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  await prisma.cart.delete({ where: { id: cart.id } });
}
