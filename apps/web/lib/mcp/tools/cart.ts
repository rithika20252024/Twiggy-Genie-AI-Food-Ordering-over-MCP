import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addToCart,
  getActiveCart,
  clearCart,
  GuardrailError,
} from "@twiggy/services";
import { prisma } from "@twiggy/db";
import { toMcpResult } from "@/lib/mcp/mcpError";
import type { McpUser } from "@/lib/mcp/tools/types";

export function registerCartTools(server: McpServer, user: McpUser): void {
  server.registerTool(
    "add_to_cart",
    {
      title: "Add dish to cart",
      description:
        "Add a dish (by dish id, e.g. D0001) to the user's cart. Enforces diet, allergen and restaurant-open guardrails in code; rejects dishes from a second restaurant while a cart is active.",
      inputSchema: {
        dish_id: z.string().min(1),
        quantity: z.number().int().positive().default(1),
        replace_cart: z.boolean().optional().default(false),
      },
    },
    async (args) => {
      try {
        if (args.replace_cart) {
          await clearCart(user.id);
        }

        const result = await addToCart(user.id, args.dish_id, args.quantity);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                cart: result.cart,
                items: result.items.map((i) => ({
                  dish_id: i.dish.id,
                  name: i.dish.name,
                  price: i.dish.price,
                  quantity: i.quantity,
                })),
                total: result.total,
                budgetWarning: result.budgetWarning,
              }),
            },
          ],
        };
      } catch (err) {
        // Enrich DIFFERENT_RESTAURANT with the existing restaurant's name
        // so the agent can offer to clear the cart and retry.
        if (err instanceof GuardrailError && err.code === "DIFFERENT_RESTAURANT") {
          const existingId = err.meta?.existingRestaurantId as string | undefined;
          let existingName: string | undefined;
          if (existingId) {
            const r = await prisma.restaurant.findUnique({ where: { id: existingId } });
            existingName = r?.name ?? undefined;
          }
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  error: err.code,
                  message:
                    "Your active cart is with a different restaurant. Ask the user whether to clear it and retry, then call add_to_cart again with replace_cart: true.",
                  meta: { ...err.meta, existingRestaurantName: existingName },
                }),
              },
            ],
            isError: true as const,
          };
        }
        return toMcpResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      title: "View cart",
      description: "Return the user's active cart with items, quantities, and total.",
      inputSchema: {},
    },
    async () => {
      try {
        const cart = await getActiveCart(user.id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                cart
                  ? {
                      cart_id: cart.cart.id,
                      restaurant_id: cart.cart.restaurantId,
                      items: cart.items.map((i) => ({
                        dish_id: i.dish.id,
                        name: i.dish.name,
                        price: i.dish.price,
                        quantity: i.quantity,
                      })),
                      total: cart.total,
                    }
                  : { cart: null, items: [], total: 0 }
              ),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );
}
