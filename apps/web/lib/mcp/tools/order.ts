import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { previewOrder, placeOrder, trackOrder, cancelOrder } from "@twiggy/services";
import { toMcpResult } from "@/lib/mcp/mcpError";
import type { McpUser } from "@/lib/mcp/tools/types";

export function registerOrderTools(server: McpServer, user: McpUser): void {
  server.registerTool(
    "preview_order",
    {
      title: "Preview order",
      description:
        "Snapshot the active cart and return a confirmation_id plus total. The confirmation_id is required by place_order and expires in 5 minutes.",
      inputSchema: {},
    },
    async () => {
      try {
        const result = await previewOrder(user.id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                confirmation_id: result.confirmationId,
                total: result.total,
                items: result.items,
                expires_at: result.expiresAt.toISOString(),
                note: "Confirm with the user before calling place_order with this confirmation_id.",
              }),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      title: "Place order",
      description:
        "Place the order using a confirmation_id from preview_order. Fails without a valid, unused, unexpired confirmation whose snapshot matches the current cart.",
      inputSchema: {
        confirmation_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const order = await placeOrder(user.id, args.confirmation_id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                order_id: order.id,
                status: order.status,
                total: order.totalAmount,
                eta_minutes: order.estimatedEta,
                restaurant_id: order.restaurantId,
              }),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      title: "Track order",
      description: "Return the current status of one of the user's orders by order id.",
      inputSchema: {
        order_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const order = await trackOrder(user.id, args.order_id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                order_id: order.id,
                status: order.status,
                total: order.totalAmount,
                eta_minutes: order.estimatedEta,
                updated_at: order.updatedAt.toISOString(),
              }),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel order",
      description: "Cancel an order that is still PLACED or ACCEPTED.",
      inputSchema: {
        order_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const order = await cancelOrder(user.id, args.order_id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ success: true, order_id: order.id, status: order.status, message: "Order cancelled." }),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );
}
