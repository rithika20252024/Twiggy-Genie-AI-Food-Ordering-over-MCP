import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { getActiveCart } from "@twiggy/services";

/**
 * GET /api/cart — current active cart for the Genie cart panel.
 *
 * Bearer-authenticated. Returns `{ cart_id, restaurant_id, items, total }` or
 * the empty-cart shape when no active cart exists.
 */
export async function GET(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const cart = await getActiveCart(user.id);
  if (!cart) {
    return NextResponse.json({ cart_id: null, restaurant_id: null, items: [], total: 0 });
  }

  return NextResponse.json({
    cart_id: cart.cart.id,
    restaurant_id: cart.cart.restaurantId,
    items: cart.items.map((i) => ({
      dish_id: i.dish.id,
      name: i.dish.name,
      price: i.dish.price,
      quantity: i.quantity,
    })),
    total: cart.total,
  });
}
