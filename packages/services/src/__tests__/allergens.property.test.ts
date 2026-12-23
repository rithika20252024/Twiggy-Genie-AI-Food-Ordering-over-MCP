import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { assertNoAllergens, GuardrailError } from "../guardrails";
import type { UserProfile, DishProfile } from "../guardrails";

const ALLERGEN_POOL = [
  "peanut",
  "gluten",
  "dairy",
  "soy",
  "egg",
  "shellfish",
  "tree_nut",
];

describe("Property: assertNoAllergens is symmetric and exhaustive", () => {
  it("throws ALLERGEN_VIOLATION iff user and dish allergens overlap — 1000 runs", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALLERGEN_POOL), { maxLength: 7 }),
        fc.array(fc.constantFrom(...ALLERGEN_POOL), { maxLength: 7 }),
        (userAllergens, dishAllergens) => {
          const hasOverlap = userAllergens.some((a) =>
            dishAllergens.includes(a)
          );

          const user = { allergens: userAllergens } as UserProfile;
          const dish = { allergens: dishAllergens } as DishProfile;

          if (hasOverlap) {
            // Must throw
            expect(() => assertNoAllergens(user, dish)).toThrow(GuardrailError);
            try {
              assertNoAllergens(user, dish);
            } catch (e) {
              const err = e as GuardrailError;
              expect(err.code).toBe("ALLERGEN_VIOLATION");
              expect(err.meta?.allergen).toBeDefined();
              // The reported allergen must actually be in both lists
              expect(userAllergens).toContain(err.meta?.allergen as string);
              expect(dishAllergens).toContain(err.meta?.allergen as string);
            }
          } else {
            // Must not throw
            expect(() => assertNoAllergens(user, dish)).not.toThrow();
          }
        }
      ),
      { numRuns: 1000 }
    );
  });

  it("empty user allergens never trigger a violation", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALLERGEN_POOL), { maxLength: 7 }),
        (dishAllergens) => {
          const user = { allergens: [] } as UserProfile;
          const dish = { allergens: dishAllergens } as DishProfile;
          expect(() => assertNoAllergens(user, dish)).not.toThrow();
        }
      ),
      { numRuns: 200 }
    );
  });

  it("empty dish allergens never trigger a violation", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ALLERGEN_POOL), { maxLength: 7 }),
        (userAllergens) => {
          const user = { allergens: userAllergens } as UserProfile;
          const dish = { allergens: [] } as DishProfile;
          expect(() => assertNoAllergens(user, dish)).not.toThrow();
        }
      ),
      { numRuns: 200 }
    );
  });
});
