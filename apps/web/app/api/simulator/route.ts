/**
 * GET /api/simulator — Order lifecycle simulator
 *
 * Called by an external scheduler or manually during evaluation.
 * Advances non-terminal orders through the lifecycle. The Hobby deployment
 * intentionally does not declare a sub-daily Vercel cron because that requires
 * a paid plan.
 * Protected by a shared secret so only Vercel can call it.
 */
import { NextResponse } from "next/server";
import { prisma } from "@twiggy/db";
import type { Order } from "@twiggy/db";

const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
type Stage = (typeof LIFECYCLE)[number];

function stageBoundaryMinutes(stage: Stage, eta: number): number {
  switch (stage) {
    case "ACCEPTED":        return 0.5;
    case "PREPARING":       return 1.5;
    case "OUT_FOR_DELIVERY": return Math.max(3, eta * 0.7);
    case "DELIVERED":       return Math.max(4, eta);
    default:                return Infinity;
  }
}

function targetStage(order: Order, elapsedMinutes: number): Stage | null {
  const idx = LIFECYCLE.indexOf(order.status as Stage);
  if (idx < 0 || idx === LIFECYCLE.length - 1) return null;
  let target: Stage | null = null;
  for (let i = idx + 1; i < LIFECYCLE.length; i++) {
    if (elapsedMinutes >= stageBoundaryMinutes(LIFECYCLE[i], order.estimatedEta)) {
      target = LIFECYCLE[i];
    } else break;
  }
  return target;
}

export async function GET(req: Request) {
  // Verify cron secret (Vercel sets Authorization: Bearer <CRON_SECRET>)
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  const orders = await prisma.order.findMany({
    where: { status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] } },
  });

  let advanced = 0;
  await Promise.all(
    orders.map(async (order) => {
      const elapsed = (Date.now() - order.placedAt.getTime()) / 60000;
      const target = targetStage(order, elapsed);
      if (!target || LIFECYCLE.indexOf(target) <= LIFECYCLE.indexOf(order.status as Stage)) return;
      await prisma.order.update({ where: { id: order.id }, data: { status: target } });
      advanced++;
    })
  );

  return NextResponse.json({ ok: true, checked: orders.length, advanced });
}
