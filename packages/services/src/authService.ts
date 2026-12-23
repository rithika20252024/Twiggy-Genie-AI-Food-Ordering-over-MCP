import { prisma } from "@twiggy/db";
import type { Diet, User } from "@twiggy/db";
import bcrypt from "bcryptjs";
import { EmailTakenError } from "./errors";

const BCRYPT_ROUNDS = 12;

export interface EvalUserProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  budget?: number;
}

/**
 * Creates a fresh isolated User + UserToken for automated tests.
 * No email or password required — the token is the only credential.
 * Returns the token string.
 */
export async function createEvalUser(profile: EvalUserProfile): Promise<string> {
  const result = await prisma.user.create({
    data: {
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      defaultBudget: profile.budget ?? null,
      tokens: {
        create: {},  // cuid() default on UserToken.token
      },
    },
    include: { tokens: true },
  });
  return result.tokens[0].token;
}

/**
 * Validates a bearer token and returns the associated User, or null.
 */
export async function validateToken(token: string): Promise<User | null> {
  const userToken = await prisma.userToken.findUnique({
    where: { token },
    include: { user: true },
  });
  return userToken?.user ?? null;
}

/**
 * Creates a user with email + hashed password and an initial token.
 * Throws EmailTakenError if the email is already registered.
 * Returns the token string.
 */
export async function createUser(
  email: string,
  password: string,
  profile: EvalUserProfile
): Promise<string> {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new EmailTakenError(email);

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const result = await prisma.user.create({
    data: {
      email,
      passwordHash,
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      defaultBudget: profile.budget ?? null,
      tokens: { create: {} },
    },
    include: { tokens: true },
  });
  return result.tokens[0].token;
}

/**
 * Verifies a plaintext password against a bcrypt hash.
 */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Creates a new UserToken for an existing user and returns the token string.
 */
export async function createToken(userId: string): Promise<string> {
  const userToken = await prisma.userToken.create({
    data: { userId },
  });
  return userToken.token;
}
