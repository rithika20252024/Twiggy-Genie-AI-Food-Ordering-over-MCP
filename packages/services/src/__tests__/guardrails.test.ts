import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  assertDietCompatible,
  assertNoAllergens,
  assertRestaurantOpen,
  assertConfirmationValid,
  assertBudgetLimit,
  GuardrailError,
} from "../guardrails";
import type {
  UserProfile,
  DishProfile,
  RestaurantProfile,
  ConfirmationProfile,
} from "../guardrails";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function vegUser(): UserProfile {
  return { diet: "veg", allergens: [] };
}
function jainUser(): UserProfile {
  return { diet: "jain", allergens: [] };
}
function eggetarianUser(): UserProfile {
  return { diet: "eggetarian", allergens: [] };
}
function nonvegUser(): UserProfile {
  return { diet: "nonveg", allergens: [] };
}

function vegDish(): DishProfile {
  return { vegType: "veg", jainFriendly: true, allergens: [] };
}
function eggDish(): DishProfile {
  return { vegType: "egg", jainFriendly: false, allergens: [] };
}
function nonvegDish(): DishProfile {
  return { vegType: "nonveg", jainFriendly: false, allergens: [] };
}

function openRestaurant(): RestaurantProfile {
  return { isOpen: true, openHours: "10:00-23:00" };
}
function closedRestaurant(): RestaurantProfile {
  return { isOpen: false, openHours: "10:00-23:00" };
}

/**
 * Returns a Date whose IST time is the given hours:minutes.
 * IST = UTC + 5:30, so IST 09:00 = UTC 03:30.
 */
function dateAtIST(hours: number, minutes: number): Date {
  // Convert IST to UTC: subtract 5h30m
  const utcHours = hours - 5;
  const utcMinutes = minutes - 30;
  const d = new Date(0);
  d.setUTCHours(utcHours, utcMinutes, 0, 0);
  return d;
}

// ---------------------------------------------------------------------------
// assertDietCompatible (Requirements 5.2–5.5)
// ---------------------------------------------------------------------------

describe("assertDietCompatible", () => {
  // 5.2 — veg user + non-veg dish → DIET_VIOLATION
  it("throws DIET_VIOLATION for veg user eating egg dish", () => {
    expect(() => assertDietCompatible(vegUser(), eggDish())).toThrow(GuardrailError);
    try {
      assertDietCompatible(vegUser(), eggDish());
    } catch (e) {
      expect((e as GuardrailError).code).toBe("DIET_VIOLATION");
    }
  });

  it("throws DIET_VIOLATION for veg user eating nonveg dish", () => {
    expect(() => assertDietCompatible(vegUser(), nonvegDish())).toThrow(GuardrailError);
  });

  it("does NOT throw for veg user eating veg dish", () => {
    expect(() => assertDietCompatible(vegUser(), vegDish())).not.toThrow();
  });

  // 5.3 — jain user
  it("throws DIET_VIOLATION for jain user eating egg dish", () => {
    expect(() => assertDietCompatible(jainUser(), eggDish())).toThrow(GuardrailError);
    try {
      assertDietCompatible(jainUser(), eggDish());
    } catch (e) {
      expect((e as GuardrailError).code).toBe("DIET_VIOLATION");
    }
  });

  it("throws DIET_VIOLATION for jain user eating veg-but-not-jain-friendly dish", () => {
    const nonJainVeg: DishProfile = { vegType: "veg", jainFriendly: false, allergens: [] };
    expect(() => assertDietCompatible(jainUser(), nonJainVeg)).toThrow(GuardrailError);
    try {
      assertDietCompatible(jainUser(), nonJainVeg);
    } catch (e) {
      expect((e as GuardrailError).code).toBe("DIET_VIOLATION");
    }
  });

  it("does NOT throw for jain user eating veg + jain-friendly dish", () => {
    const jainFriendly: DishProfile = { vegType: "veg", jainFriendly: true, allergens: [] };
    expect(() => assertDietCompatible(jainUser(), jainFriendly)).not.toThrow();
  });

  // 5.4 — eggetarian user
  it("throws DIET_VIOLATION for eggetarian user eating nonveg dish", () => {
    expect(() => assertDietCompatible(eggetarianUser(), nonvegDish())).toThrow(GuardrailError);
    try {
      assertDietCompatible(eggetarianUser(), nonvegDish());
    } catch (e) {
      expect((e as GuardrailError).code).toBe("DIET_VIOLATION");
    }
  });

  it("does NOT throw for eggetarian user eating egg dish", () => {
    expect(() => assertDietCompatible(eggetarianUser(), eggDish())).not.toThrow();
  });

  it("does NOT throw for eggetarian user eating veg dish", () => {
    expect(() => assertDietCompatible(eggetarianUser(), vegDish())).not.toThrow();
  });

  // 5.5 — nonveg user: no restriction
  it("does NOT throw for nonveg user eating any dish", () => {
    expect(() => assertDietCompatible(nonvegUser(), vegDish())).not.toThrow();
    expect(() => assertDietCompatible(nonvegUser(), eggDish())).not.toThrow();
    expect(() => assertDietCompatible(nonvegUser(), nonvegDish())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// assertNoAllergens (Requirements 5.6–5.7)
// ---------------------------------------------------------------------------

describe("assertNoAllergens", () => {
  // 5.6 — overlap → ALLERGEN_VIOLATION
  it("throws ALLERGEN_VIOLATION when user and dish allergens overlap", () => {
    const user: UserProfile = { diet: "veg", allergens: ["peanut", "gluten"] };
    const dish: DishProfile = { vegType: "veg", jainFriendly: true, allergens: ["peanut"] };
    expect(() => assertNoAllergens(user, dish)).toThrow(GuardrailError);
    try {
      assertNoAllergens(user, dish);
    } catch (e) {
      const err = e as GuardrailError;
      expect(err.code).toBe("ALLERGEN_VIOLATION");
      expect(err.meta?.allergen).toBe("peanut");
    }
  });

  it("reports the first overlapping allergen in meta", () => {
    const user: UserProfile = { diet: "veg", allergens: ["dairy", "soy"] };
    const dish: DishProfile = { vegType: "veg", jainFriendly: true, allergens: ["soy", "tree_nut"] };
    try {
      assertNoAllergens(user, dish);
    } catch (e) {
      const err = e as GuardrailError;
      expect(err.meta?.allergen).toBe("soy");
    }
  });

  // 5.7 — no overlap → no throw
  it("does NOT throw when there is no allergen overlap", () => {
    const user: UserProfile = { diet: "veg", allergens: ["peanut"] };
    const dish: DishProfile = { vegType: "veg", jainFriendly: true, allergens: ["gluten"] };
    expect(() => assertNoAllergens(user, dish)).not.toThrow();
  });

  it("does NOT throw when user has no allergens", () => {
    const user: UserProfile = { diet: "veg", allergens: [] };
    const dish: DishProfile = { vegType: "veg", jainFriendly: true, allergens: ["peanut", "dairy"] };
    expect(() => assertNoAllergens(user, dish)).not.toThrow();
  });

  it("does NOT throw when dish has no allergens", () => {
    const user: UserProfile = { diet: "veg", allergens: ["peanut"] };
    const dish: DishProfile = { vegType: "veg", jainFriendly: true, allergens: [] };
    expect(() => assertNoAllergens(user, dish)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// assertRestaurantOpen (Requirements 5.8–5.11)
// ---------------------------------------------------------------------------

describe("assertRestaurantOpen", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // 5.8 — isOpen: false → RESTAURANT_CLOSED
  it("throws RESTAURANT_CLOSED when restaurant.isOpen is false", () => {
    expect(() => assertRestaurantOpen(closedRestaurant())).toThrow(GuardrailError);
    try {
      assertRestaurantOpen(closedRestaurant());
    } catch (e) {
      expect((e as GuardrailError).code).toBe("RESTAURANT_CLOSED");
    }
  });

  // 5.9 — open flag true but outside hours → RESTAURANT_CLOSED
  it("throws RESTAURANT_CLOSED at 09:00 IST for a 10:00-23:00 restaurant", () => {
    // 09:00 IST = 03:30 UTC
    vi.setSystemTime(dateAtIST(9, 0));
    expect(() => assertRestaurantOpen(openRestaurant())).toThrow(GuardrailError);
    try {
      assertRestaurantOpen(openRestaurant());
    } catch (e) {
      expect((e as GuardrailError).code).toBe("RESTAURANT_CLOSED");
    }
  });

  it("throws RESTAURANT_CLOSED at 23:30 IST for a 10:00-23:00 restaurant", () => {
    vi.setSystemTime(dateAtIST(23, 30));
    expect(() => assertRestaurantOpen(openRestaurant())).toThrow(GuardrailError);
  });

  // 5.10 — open flag true and within hours → no throw
  it("does NOT throw at 12:00 IST for a 10:00-23:00 restaurant", () => {
    vi.setSystemTime(dateAtIST(12, 0));
    expect(() => assertRestaurantOpen(openRestaurant())).not.toThrow();
  });

  it("does NOT throw at 10:00 IST (opening time) for a 10:00-23:00 restaurant", () => {
    vi.setSystemTime(dateAtIST(10, 0));
    expect(() => assertRestaurantOpen(openRestaurant())).not.toThrow();
  });

  it("does NOT throw at 22:59 IST (1 min before close) for a 10:00-23:00 restaurant", () => {
    vi.setSystemTime(dateAtIST(22, 59));
    expect(() => assertRestaurantOpen(openRestaurant())).not.toThrow();
  });

  // 5.11 — IST evaluation is timezone-agnostic (implicit: vi.setSystemTime controls new Date())
  it("evaluates hours in IST regardless of system timezone (UTC offset test)", () => {
    // 03:30 UTC = 09:00 IST — should be CLOSED for 10:00-23:00
    const utc0330 = new Date("2024-01-15T03:30:00.000Z");
    vi.setSystemTime(utc0330);
    expect(() => assertRestaurantOpen(openRestaurant())).toThrow(GuardrailError);

    // 04:30 UTC = 10:00 IST — should be OPEN for 10:00-23:00
    const utc0430 = new Date("2024-01-15T04:30:00.000Z");
    vi.setSystemTime(utc0430);
    expect(() => assertRestaurantOpen(openRestaurant())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// assertConfirmationValid (Requirements 5.12–5.14)
// ---------------------------------------------------------------------------

describe("assertConfirmationValid", () => {
  const userId = "user_123";

  function validConfirmation(): ConfirmationProfile {
    return {
      userId,
      used: false,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 minutes from now
    };
  }

  // 5.12 — wrong userId → INVALID_CONFIRMATION
  it("throws INVALID_CONFIRMATION when userId does not match", () => {
    const conf = validConfirmation();
    expect(() => assertConfirmationValid(conf, "other_user")).toThrow(GuardrailError);
    try {
      assertConfirmationValid(conf, "other_user");
    } catch (e) {
      expect((e as GuardrailError).code).toBe("INVALID_CONFIRMATION");
    }
  });

  // 5.13 — used → USED_CONFIRMATION
  it("throws USED_CONFIRMATION when confirmation.used is true", () => {
    const conf = { ...validConfirmation(), used: true };
    expect(() => assertConfirmationValid(conf, userId)).toThrow(GuardrailError);
    try {
      assertConfirmationValid(conf, userId);
    } catch (e) {
      expect((e as GuardrailError).code).toBe("USED_CONFIRMATION");
    }
  });

  // 5.14 — expired → EXPIRED_CONFIRMATION
  it("throws EXPIRED_CONFIRMATION when expiresAt is in the past", () => {
    const conf = {
      ...validConfirmation(),
      expiresAt: new Date(Date.now() - 1000), // 1 second ago
    };
    expect(() => assertConfirmationValid(conf, userId)).toThrow(GuardrailError);
    try {
      assertConfirmationValid(conf, userId);
    } catch (e) {
      expect((e as GuardrailError).code).toBe("EXPIRED_CONFIRMATION");
    }
  });

  it("does NOT throw for a valid, unused, unexpired confirmation", () => {
    expect(() => assertConfirmationValid(validConfirmation(), userId)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// assertBudgetLimit (Requirements 5.15–5.16)
// ---------------------------------------------------------------------------

describe("assertBudgetLimit", () => {
  // 5.15 — total > 2000 → NEEDS_RECONFIRMATION
  it("returns NEEDS_RECONFIRMATION for total > 2000", () => {
    expect(assertBudgetLimit(2001)).toBe("NEEDS_RECONFIRMATION");
    expect(assertBudgetLimit(5000)).toBe("NEEDS_RECONFIRMATION");
    expect(assertBudgetLimit(10000)).toBe("NEEDS_RECONFIRMATION");
  });

  // 5.16 — total <= 2000 → OK
  it("returns OK for total <= 2000", () => {
    expect(assertBudgetLimit(2000)).toBe("OK");
    expect(assertBudgetLimit(1999)).toBe("OK");
    expect(assertBudgetLimit(0)).toBe("OK");
    expect(assertBudgetLimit(500)).toBe("OK");
  });

  it("boundary: exactly 2000 returns OK", () => {
    expect(assertBudgetLimit(2000)).toBe("OK");
  });

  it("boundary: 2001 returns NEEDS_RECONFIRMATION", () => {
    expect(assertBudgetLimit(2001)).toBe("NEEDS_RECONFIRMATION");
  });
});
