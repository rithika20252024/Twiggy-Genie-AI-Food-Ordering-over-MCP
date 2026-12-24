import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { searchRestaurants, getMenu } from "@twiggy/services";
import { toMcpResult } from "@/lib/mcp/mcpError";
import type { McpUser } from "@/lib/mcp/tools/types";

export function registerSearchTools(server: McpServer, user: McpUser): void {
  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description:
        "Search Twiggy restaurants by city, cuisine, veg availability, price, ETA and rating. ETAs are computed from your saved location when available.",
      inputSchema: {
        city: z.string().optional(),
        cuisine: z.string().optional(),
        veg_only: z.boolean().optional(),
        max_price: z.number().int().positive().optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        min_rating: z.number().min(0).max(5).optional(),
      },
    },
    async (args) => {
      try {
        const results = await searchRestaurants(
          {
            city: args.city,
            cuisine: args.cuisine,
            vegOnly: args.veg_only,
            maxPrice: args.max_price,
            maxEtaMinutes: args.max_eta_minutes,
            minRating: args.min_rating,
          },
          user.lat ?? undefined,
          user.lng ?? undefined
        );
        return {
          content: [
            { type: "text" as const, text: JSON.stringify({ restaurants: results }) },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get restaurant menu",
      description:
        "Fetch the full menu (dishes with diet, allergen, spice, price and prep-time metadata) for a restaurant by its id (e.g. R001).",
      inputSchema: {
        restaurant_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        const menu = await getMenu(args.restaurant_id);
        if (!menu) {
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ error: "NotFoundError", message: `Restaurant not found: ${args.restaurant_id}` }),
              },
            ],
            isError: true as const,
          };
        }
        return {
          content: [
            { type: "text" as const, text: JSON.stringify({ restaurant: menu.restaurant, dishes: menu.dishes }) },
          ],
        };
      } catch (err) {
        return toMcpResult(err);
      }
    }
  );
}
