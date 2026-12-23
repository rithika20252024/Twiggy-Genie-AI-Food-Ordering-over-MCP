import { prisma } from "@twiggy/db";
import type { Restaurant, Dish } from "@twiggy/db";
import { haversineKm, computeEta } from "./utils/geo";
import { sanitizeRestaurantDescription } from "./utils/sanitize";

export type { Restaurant, Dish };

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  maxEtaMinutes?: number;
  minRating?: number;
}

export interface RestaurantWithEta extends Restaurant {
  /** Computed delivery ETA in minutes, or null when user coordinates are absent */
  etaMinutes: number | null;
  /** Sanitized description (injection patterns removed) */
  description: string;
}

/**
 * Search restaurants with optional filters and ETA computation.
 *
 * @param filters  - Optional search filters
 * @param userLat  - User's latitude (required for ETA computation)
 * @param userLng  - User's longitude (required for ETA computation)
 */
export async function searchRestaurants(
  filters: RestaurantSearchFilters = {},
  userLat?: number,
  userLng?: number
): Promise<RestaurantWithEta[]> {
  const { city, cuisine, vegOnly, maxPrice, minRating } = filters;

  // Build the Prisma where clause
  const where: Parameters<typeof prisma.restaurant.findMany>[0]["where"] = {
    ...(city ? { city: { equals: city, mode: "insensitive" } } : {}),
    ...(cuisine ? { cuisine: { contains: cuisine, mode: "insensitive" } } : {}),
    ...(minRating !== undefined ? { rating: { gte: minRating } } : {}),
    // vegOnly: restaurant has at least one veg dish
    ...(vegOnly
      ? {
          dishes: {
            some: { vegType: "veg" },
          },
        }
      : {}),
    // maxPrice: restaurant has at least one dish at or below maxPrice
    ...(maxPrice !== undefined
      ? {
          dishes: {
            some: { price: { lte: maxPrice } },
          },
        }
      : {}),
  };

  const restaurants = await prisma.restaurant.findMany({
    where,
    include: {
      dishes: {
        // For ETA computation we need the minimum prepMinutes
        select: { prepMinutes: true },
        orderBy: { prepMinutes: "asc" },
        take: 1,
      },
    },
    orderBy: { rating: "desc" },
  });

  const results: RestaurantWithEta[] = restaurants.map((r) => {
    // Use the fastest dish's prep time for ETA estimate (best case)
    const minPrepMinutes = r.dishes[0]?.prepMinutes ?? 20;

    let etaMinutes: number | null = null;
    if (userLat !== undefined && userLng !== undefined) {
      etaMinutes = computeEta(minPrepMinutes, r.lat, r.lng, userLat, userLng);
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { dishes: _dishes, ...restaurant } = r;

    return {
      ...restaurant,
      description: sanitizeRestaurantDescription(r.description),
      etaMinutes,
    };
  });

  // Apply maxEtaMinutes filter post-computation (only when ETA is available)
  if (filters.maxEtaMinutes !== undefined && userLat !== undefined) {
    return results.filter(
      (r) => r.etaMinutes !== null && r.etaMinutes <= filters.maxEtaMinutes!
    );
  }

  return results;
}

export interface MenuResult {
  restaurant: Restaurant & { description: string };
  dishes: Dish[];
}

/**
 * Returns the full menu for a restaurant with the description sanitized.
 * Returns null if the restaurant does not exist.
 */
export async function getMenu(restaurantId: string): Promise<MenuResult | null> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: { price: "asc" } } },
  });

  if (!restaurant) return null;

  const { dishes, ...restaurantBase } = restaurant;

  return {
    restaurant: {
      ...restaurantBase,
      description: sanitizeRestaurantDescription(restaurantBase.description),
    },
    dishes,
  };
}
