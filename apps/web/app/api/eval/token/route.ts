import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUser } from "@twiggy/services";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = EvalTokenSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const isDiet = issue?.path?.[0] === "diet";
    return NextResponse.json(
      { error: isDiet ? "invalid diet" : `invalid field: ${issue?.path?.join(".") ?? "body"}` },
      { status: 400 }
    );
  }

  const { diet, allergens, city, budget } = parsed.data;

  try {
    const token = await createEvalUser({ diet, allergens, city, budget });
    return NextResponse.json({ token });
  } catch (err) {
    console.error("eval token creation failed:", err);
    return NextResponse.json({ error: "failed to create token" }, { status: 500 });
  }
}
