import { prisma } from "@twiggy/db";
import type { Order } from "@twiggy/db";
import {
  assertConfirmationValid,
  assertCartMatchesSnapshot,
  type CartSnapshotItem,
} from "./guardrails";
import { EmptyCartError, NotFoundError, CancelNotAllowedError } from "./errors";
import { computeEta } from "./utils/geo";

export type { Order };

export type CartSnapshot = CartSnapshotItem[];

export interface PreviewResult {
  confirmationId: string;
  total: number;
  items: CartSnapshot;
  expiresAt: Date;
}

const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CANCELLABLE_STATUSES = ["PLACED", "ACCEPTED"] as const;

/**
 * Snapshots the active cart into an OrderConfirmation.
 * The confirmation_id must be passed to place_order within 5 minutes.
 */
export async function previewOrder(userId: string): Promise<PreviewResult> {
  const cart = await prisma.cart.findFirst({
    where: { userId, status: "active" },
    include: { items: { include: { dish: true } } },
  });

  if (!cart || cart.items.length === 0) throw new EmptyCartError();

  const items: CartSnapshot = cart.items.map((ci) => ({
    dishId: ci.dishId,
    name: ci.dish.name,
    qty: ci.quantity,
    price: ci.dish.price,
  }));

  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const confirmation = await prisma.orderConfirmation.create({
    data: {
      userId,
      cartId: cart.id,
      cartSnapshot: items as object,
      totalAmount: total,
      expiresAt,
    },
  });

  return { confirmationId: confirmation.id, total, items, expiresAt };
}

/**
 * Places an order inside a Prisma transaction.
 *
 * Transaction steps:
 *   1. assertConfirmationValid   — ownership, used, expiry
 *   2. assertCartMatchesSnapshot — live cart === snapshot
 *   3. Create Order
 *   4. Mark confirmation used = true
 *   5. Set cart status = "ordered"
 */
export async function placeOrder(userId: string, confirmationId: string): Promise<Order> {
  return prisma.$transaction(async (tx) => {
    // 1. Fetch and validate confirmation
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { id: confirmationId },
    });
    if (!confirmation) throw new NotFoundError("OrderConfirmation", confirmationId);

    assertConfirmationValid(confirmation, userId);

    // 2. Fetch live cart items
    const liveItems = await tx.cartItem.findMany({
      where: { cartId: confirmation.cartId },
      include: { dish: true },
      orderBy: { dishId: "asc" },
    });

    assertCartMatchesSnapshot(liveItems, confirmation.cartSnapshot as unknown as CartSnapshot);

    // 3. Compute ETA
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const restaurant = await tx.restaurant.findUniqueOrThrow({
      where: { id: liveItems[0].dish.restaurantId },
    });

    const minPrepMinutes = Math.min(...liveItems.map((i) => i.dish.prepMinutes));
    let estimatedEta = minPrepMinutes;
    if (user.lat != null && user.lng != null) {
      estimatedEta = computeEta(
        minPrepMinutes,
        restaurant.lat,
        restaurant.lng,
        user.lat,
        user.lng
      );
    }

    // 4. Create Order
    const orderItems = liveItems.map((i) => ({
      dishId: i.dishId,
      name: i.dish.name,
      qty: i.quantity,
      price: i.dish.price,
    }));

    const order = await tx.order.create({
      data: {
        userId,
        restaurantId: restaurant.id,
        confirmationId,
        items: orderItems as object,
        totalAmount: confirmation.totalAmount,
        estimatedEta,
      },
    });

    // 5. Mark confirmation used and cart ordered
    await tx.orderConfirmation.update({
      where: { id: confirmationId },
      data: { used: true },
    });
    await tx.cart.update({
      where: { id: confirmation.cartId },
      data: { status: "ordered" },
    });

    return order;
  });
}

/**
 * Returns an order if it belongs to the user.
 */
export async function trackOrder(userId: string, orderId: string): Promise<Order> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) throw new NotFoundError("Order", orderId);
  return order;
}

/**
 * Cancels an order. Only allowed when status is PLACED or ACCEPTED.
 */
export async function cancelOrder(userId: string, orderId: string): Promise<Order> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) throw new NotFoundError("Order", orderId);

  if (!CANCELLABLE_STATUSES.includes(order.status as typeof CANCELLABLE_STATUSES[number])) {
    throw new CancelNotAllowedError(order.status);
  }

  return prisma.order.update({
    where: { id: orderId },
    data: { status: "CANCELLED" },
  });
}
