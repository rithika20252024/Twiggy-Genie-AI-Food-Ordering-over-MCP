import { NextResponse } from "next/server";
import { z } from "zod";
import { createUser } from "@twiggy/services";
import { EmailTakenError } from "@twiggy/services";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  profile: z.object({
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
    allergens: z.array(z.string()).default([]),
    city: z.string().min(1),
    budget: z.number().int().positive().optional(),
  }),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid signup payload" }, { status: 400 });
  }

  const { email, password, profile } = parsed.data;

  try {
    const token = await createUser(email, password, profile);
    return NextResponse.json({ token });
  } catch (err) {
    if (err instanceof EmailTakenError) {
      return NextResponse.json({ error: "email already taken" }, { status: 409 });
    }
    console.error("signup failed:", err);
    return NextResponse.json({ error: "signup failed" }, { status: 500 });
  }
}
