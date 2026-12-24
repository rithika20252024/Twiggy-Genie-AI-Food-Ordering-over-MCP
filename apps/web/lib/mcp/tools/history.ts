import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { prisma } from "@twiggy/db";
import { toMcpResult } from "@/lib/mcp/mcpError";
import type { McpUser } from "@/lib/mcp/tools/types";

export function registerHistoryTools(server: McpServer, user: McpUser): void {
  server.registerTool(
    "get_past_orders",
    {
      title: "Get past orders",
      description:
        "Return the user's five most recent orders (newest first) with status, total, restaurant and items. Use them to suggest 'your usual' when the user asks for food without naming a dish.",
      inputSchema: {},
    },
    async () => {
      try {
        const orders = await prisma.order.findMany({
          where: { userId: user.id },
          orderBy: { placedAt: "desc" },
          take: 5,
        });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                orders: orders.map((order) => ({
                  order_id: order.id,
                  status: order.status,
                  total: order.totalAmount,
                  restaurant_id: order.restaurantId,
                  items: order.items,
                  placed_at: order.placedAt.toISOString(),
                })),
              }),
            },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );
}
