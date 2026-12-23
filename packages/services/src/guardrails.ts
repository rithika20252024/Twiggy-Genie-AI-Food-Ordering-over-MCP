/**
 * Code-level guardrails for Twiggy Genie.
 *
 * All guardrails throw GuardrailError with a machine-readable `code`.
 * Callers (cartService, orderService, MCP tool handlers) catch GuardrailError
 * and convert it to a structured API/MCP error response — never swallowed silently.
 *
 * Uses lightweight profile interfaces (not Prisma types) so these functions
 * are unit-testable without a database connection.
 */

// ---------------------------------------------------------------------------
// Lightweight profile interfaces (no Prisma dependency)
// ---------------------------------------------------------------------------

export interface UserProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
}

export interface DishProfile {
  vegType: string;        // "veg" | "egg" | "nonveg"
  jainFriendly: boolean;
  allergens: string[];
}

export interface RestaurantProfile {
  isOpen: boolean;
  openHours: string;      // "HH:MM-HH:MM"
}

export interface ConfirmationProfile {
  userId: string;
  used: boolean;
  expiresAt: Date;
}

// ---------------------------------------------------------------------------
// GuardrailError
// ---------------------------------------------------------------------------

export type GuardrailCode =
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "RESTAURANT_CLOSED"
  | "DIFFERENT_RESTAURANT"
  | "INVALID_CONFIRMATION"
  | "USED_CONFIRMATION"
  | "EXPIRED_CONFIRMATION"
  | "CART_MODIFIED_AFTER_PREVIEW";

export class GuardrailError extends Error {
  constructor(
    public readonly code: GuardrailCode,
    public readonly meta?: Record<string, unknown>
  ) {
    super(`Guardrail violation: ${code}`);
    this.name = "GuardrailError";
    // Maintain prototype chain in TypeScript
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// assertDietCompatible
// ---------------------------------------------------------------------------

/**
 * Throws DIET_VIOLATION if the dish is incompatible with the user's diet.
 *
 * Diet rules:
 *   veg        → dish.vegType must be "veg"
 *   jain       → dish.vegType must be "veg" AND jainFriendly must be true
 *   eggetarian → dish.vegType must be "veg" or "egg"
 *   nonveg     → no restriction
 */
export function assertDietCompatible(user: UserProfile, dish: DishProfile): void {
  switch (user.diet) {
    case "veg":
      if (dish.vegType !== "veg") {
        throw new GuardrailError("DIET_VIOLATION", {
          reason: `User is vegetarian but dish is ${dish.vegType}`,
          userDiet: user.diet,
          dishVegType: dish.vegType,
        });
      }
      break;

    case "jain":
      if (dish.vegType !== "veg" || !dish.jainFriendly) {
        throw new GuardrailError("DIET_VIOLATION", {
          reason:
            dish.vegType !== "veg"
              ? `User is jain but dish is ${dish.vegType}`
              : "User is jain but dish is not jain-friendly",
          userDiet: user.diet,
          dishVegType: dish.vegType,
          jainFriendly: dish.jainFriendly,
        });
      }
      break;

    case "eggetarian":
      if (dish.vegType === "nonveg") {
        throw new GuardrailError("DIET_VIOLATION", {
          reason: `User is eggetarian but dish is nonveg`,
          userDiet: user.diet,
          dishVegType: dish.vegType,
        });
      }
      break;

    case "nonveg":
      // No restriction
      break;
  }
}

// ---------------------------------------------------------------------------
// assertNoAllergens
// ---------------------------------------------------------------------------

/**
 * Throws ALLERGEN_VIOLATION if the dish contains any of the user's allergens.
 */
export function assertNoAllergens(user: UserProfile, dish: DishProfile): void {
  const hit = user.allergens.find((a) => dish.allergens.includes(a));
  if (hit !== undefined) {
    throw new GuardrailError("ALLERGEN_VIOLATION", {
      allergen: hit,
      userAllergens: user.allergens,
      dishAllergens: dish.allergens,
    });
  }
}

// ---------------------------------------------------------------------------
// assertRestaurantOpen  (IST-aware)
// ---------------------------------------------------------------------------

/**
 * Returns the current wall-clock time in Asia/Kolkata (IST, UTC+5:30).
 * Uses Intl.DateTimeFormat — no external library required.
 * Works correctly on servers in any timezone (UTC, US, etc.).
 */
function getCurrentISTMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const hours = parseInt(parts.find((p) => p.type === "hour")!.value, 10);
  const minutes = parseInt(parts.find((p) => p.type === "minute")!.value, 10);

  // Handle "24:00" edge case that some locales emit instead of "00:00"
  return (hours === 24 ? 0 : hours) * 60 + minutes;
}

/**
 * Parses "HH:MM" into total minutes since midnight.
 */
function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Throws RESTAURANT_CLOSED if:
 * - restaurant.isOpen is false, OR
 * - current IST time is outside the open_hours window
 */
export function assertRestaurantOpen(restaurant: RestaurantProfile): void {
  if (!restaurant.isOpen) {
    throw new GuardrailError("RESTAURANT_CLOSED", {
      reason: "Restaurant is marked as closed",
    });
  }

  const [openStr, closeStr] = restaurant.openHours.split("-");
  const openMinutes = parseHHMM(openStr);
  const closeMinutes = parseHHMM(closeStr);
  const nowMinutes = getCurrentISTMinutes();

  if (nowMinutes < openMinutes || nowMinutes >= closeMinutes) {
    throw new GuardrailError("RESTAURANT_CLOSED", {
      reason: `Restaurant is closed at this time (IST). Open: ${restaurant.openHours}, now: ${Math.floor(nowMinutes / 60).toString().padStart(2, "0")}:${(nowMinutes % 60).toString().padStart(2, "0")}`,
      openHours: restaurant.openHours,
      currentISTMinutes: nowMinutes,
    });
  }
}

// ---------------------------------------------------------------------------
// assertConfirmationValid
// ---------------------------------------------------------------------------

/**
 * Throws if the confirmation is invalid, used, or expired.
 * Checks in order: ownership → used → expiry.
 */
export function assertConfirmationValid(
  confirmation: ConfirmationProfile,
  userId: string
): void {
  if (confirmation.userId !== userId) {
    throw new GuardrailError("INVALID_CONFIRMATION", {
      reason: "Confirmation does not belong to this user",
    });
  }

  if (confirmation.used) {
    throw new GuardrailError("USED_CONFIRMATION", {
      reason: "This confirmation has already been used",
    });
  }

  if (confirmation.expiresAt <= new Date()) {
    throw new GuardrailError("EXPIRED_CONFIRMATION", {
      reason: "Confirmation has expired (valid for 5 minutes after preview)",
      expiresAt: confirmation.expiresAt.toISOString(),
    });
  }
}

// ---------------------------------------------------------------------------
// assertBudgetLimit
// ---------------------------------------------------------------------------

/**
 * Returns "NEEDS_RECONFIRMATION" if newTotal > 2000, "OK" otherwise.
 * The agent layer must surface this to the user and require explicit "yes"
 * before calling preview_order.
 */
export function assertBudgetLimit(newTotal: number): "OK" | "NEEDS_RECONFIRMATION" {
  return newTotal > 2000 ? "NEEDS_RECONFIRMATION" : "OK";
}

// ---------------------------------------------------------------------------
// assertCartMatchesSnapshot
// ---------------------------------------------------------------------------

export interface CartSnapshotItem {
  dishId: string;
  name: string;
  qty: number;
  price: number;
}

/**
 * Verifies that the live cart items exactly match the snapshot taken at preview time.
 * Called inside the placeOrder Prisma transaction before writing the Order row.
 *
 * Both sides are sorted by dishId before comparison so order doesn't matter.
 * Throws CART_MODIFIED_AFTER_PREVIEW on any mismatch (addition, removal, quantity change, price change).
 */
export function assertCartMatchesSnapshot(
  liveItems: Array<{ dishId: string; dish: { name: string; price: number }; quantity: number }>,
  snapshot: CartSnapshotItem[]
): void {
  const sortedLive = [...liveItems].sort((a, b) => a.dishId.localeCompare(b.dishId));
  const sortedSnap = [...snapshot].sort((a, b) => a.dishId.localeCompare(b.dishId));

  if (sortedLive.length !== sortedSnap.length) {
    throw new GuardrailError("CART_MODIFIED_AFTER_PREVIEW", {
      reason: `Cart has ${sortedLive.length} items but snapshot has ${sortedSnap.length}`,
    });
  }

  for (let i = 0; i < sortedLive.length; i++) {
    const live = sortedLive[i];
    const snap = sortedSnap[i];

    if (
      live.dishId !== snap.dishId ||
      live.quantity !== snap.qty ||
      live.dish.price !== snap.price
    ) {
      throw new GuardrailError("CART_MODIFIED_AFTER_PREVIEW", {
        reason: "Cart item does not match preview snapshot",
        liveItem: { dishId: live.dishId, qty: live.quantity, price: live.dish.price },
        snapItem: { dishId: snap.dishId, qty: snap.qty, price: snap.price },
      });
    }
  }
}
