import { prisma } from "@twiggy/db";
import type { Order } from "@twiggy/db";

/**
 * Order lifecycle simulator.
 *
 * Runs inside the MCP server process and advances non-terminal orders
 * through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * using stage boundaries clocked from `placedAt`. Transitions are strictly
 * forward; CANCELLED and DELIVERED rows are never selected or rewritten.
 */

const TICK_MS = 15 * 1000;

/** Forward-only lifecycle order (CANCELLED is terminal and excluded). */
const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

type Stage = (typeof LIFECYCLE)[number];

/** Minutes elapsed since placement required to move INTO `stage`. */
function stageBoundaryMinutes(stage: Stage, estimatedEta: number): number {
  switch (stage) {
    case "ACCEPTED":
      return 0.5;
    case "PREPARING":
      return 1.5;
    case "OUT_FOR_DELIVERY":
      return Math.max(3, estimatedEta * 0.7);
    case "DELIVERED":
      return Math.max(4, estimatedEta);
    default:
      return Number.POSITIVE_INFINITY;
  }
}

/**
 * Furthest lifecycle stage whose entry boundary the order has already
 * passed, or null when no forward transition is due yet.
 */
function targetStage(order: Order, elapsedMinutes: number): Stage | null {
  const currentIdx = LIFECYCLE.indexOf(order.status as Stage);
  if (currentIdx < 0 || currentIdx === LIFECYCLE.length - 1) return null;

  let target: Stage | null = null;
  for (let i = currentIdx + 1; i < LIFECYCLE.length; i++) {
    const stage = LIFECYCLE[i];
    if (elapsedMinutes >= stageBoundaryMinutes(stage, order.estimatedEta)) {
      target = stage;
    } else {
      break;
    }
  }
  return target;
}

async function tick(): Promise<void> {
  const orders = await prisma.order.findMany({
    where: {
      status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
    },
  });

  await Promise.all(
    orders.map(async (order) => {
      const elapsedMinutes = (Date.now() - order.placedAt.getTime()) / 60000;
      const target = targetStage(order, elapsedMinutes);
      // Only write when the next stage is strictly later in the lifecycle.
      if (!target || LIFECYCLE.indexOf(target) <= LIFECYCLE.indexOf(order.status as Stage)) {
        return;
      }
      await prisma.order.update({
        where: { id: order.id },
        data: { status: target },
      });
    })
  );
}

/**
 * Starts the simulator: a 15s interval that advances non-terminal orders.
 * Tick failures are logged and swallowed so the HTTP server keeps serving.
 */
export function startSimulator(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void tick().catch((err) => {
      console.error("[simulator] tick failed:", err);
    });
  }, TICK_MS);
  return timer;
}
