import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@twiggy/db";
import { authenticateRequest } from "@/lib/auth";

function safeUser(user: {
  id: string; email: string | null; diet: string; allergens: string[];
  city: string; defaultBudget: number | null; address: string | null;
  lat: number | null; lng: number | null; createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
    defaultBudget: user.defaultBudget,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    createdAt: user.createdAt,
  };
}

export async function GET(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ profile: safeUser(user) });
}

const PatchSchema = z.object({
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  defaultBudget: z.number().int().positive().nullable().optional(),
  allergens: z.array(z.string()).optional(),
});

export async function PATCH(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid profile payload" }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: parsed.data,
  });

  return NextResponse.json({ profile: safeUser(updated) });
}
