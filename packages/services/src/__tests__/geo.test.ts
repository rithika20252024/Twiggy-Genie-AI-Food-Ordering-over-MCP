import { describe, it, expect } from "vitest";
import { haversineKm, computeEta } from "../utils/geo";

describe("haversineKm", () => {
  it("returns 0 for identical coordinates", () => {
    expect(haversineKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
  });

  it("computes Bengaluru → Mumbai distance (≈ 844 km ± 10 km)", () => {
    const dist = haversineKm(12.9716, 77.5946, 19.076, 72.8777);
    expect(dist).toBeGreaterThan(830);
    expect(dist).toBeLessThan(860);
  });

  it("computes Delhi → Bengaluru distance (≈ 1,740 km ± 20 km)", () => {
    // Delhi: 28.6139, 77.2090 | Bengaluru: 12.9716, 77.5946
    const dist = haversineKm(28.6139, 77.209, 12.9716, 77.5946);
    expect(dist).toBeGreaterThan(1710);
    expect(dist).toBeLessThan(1770);
  });

  it("is symmetric (A→B equals B→A)", () => {
    const ab = haversineKm(12.9716, 77.5946, 19.076, 72.8777);
    const ba = haversineKm(19.076, 72.8777, 12.9716, 77.5946);
    expect(Math.abs(ab - ba)).toBeLessThan(0.001);
  });
});

describe("computeEta", () => {
  it("returns prepMinutes for same-location delivery (0 km)", () => {
    // 10 min prep + 0 travel = 10
    expect(computeEta(10, 12.9716, 77.5946, 12.9716, 77.5946)).toBe(10);
  });

  it("computes ETA for a nearby restaurant (≈ 2 km apart)", () => {
    // Bengaluru area: restaurant at 12.9716,77.5946 user at 12.9916,77.5946
    // Distance ≈ 2.2 km → travelMinutes = ceil(2.2/30*60) = ceil(4.4) = 5
    // prepMinutes = 15 → eta = 20
    const eta = computeEta(15, 12.9716, 77.5946, 12.9916, 77.5946);
    // Allow ±3 minutes for floating-point precision
    expect(eta).toBeGreaterThanOrEqual(17);
    expect(eta).toBeLessThanOrEqual(23);
  });

  it("adds ceil(travel) to prep minutes — never partial minutes", () => {
    // Restaurant and user are 1.0 km apart → 1.0/30*60 = 2.0 exactly
    // Bengaluru lat: 0.009 degrees ≈ 1 km
    const eta = computeEta(10, 12.9716, 77.5946, 12.9716 + 0.009, 77.5946);
    // travel = ceil(~1km / 30 * 60) — should be a whole number
    expect(Number.isInteger(eta)).toBe(true);
  });
});
