import { prisma } from "@twiggy/db";
import type { Dish } from "@twiggy/db";

export type { Dish };

/**
 * Returns a dish by its ID (e.g. "D0001"), including the allergens array.
 * Returns null if the dish does not exist.
 */
export async function getDishById(id: string): Promise<Dish | null> {
  return prisma.dish.findUnique({
    where: { id },
  });
}
