import { validateToken } from "@twiggy/services";
import type { User } from "@twiggy/db";

/**
 * Extracts the Bearer token from an incoming request and resolves the User.
 * Returns null when the header is missing, malformed, or the token is unknown.
 */
export async function authenticateRequest(req: Request): Promise<User | null> {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return validateToken(match[1].trim());
}
