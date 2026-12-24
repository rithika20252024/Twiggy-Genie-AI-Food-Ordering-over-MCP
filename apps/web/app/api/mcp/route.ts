/**
 * /api/mcp — Twiggy Genie MCP endpoint (stateless Streamable HTTP).
 *
 * Uses the SDK's Web Standard transport directly. The previous implementation
 * wrapped it in an incomplete Node response shim, which failed on Vercel with
 * `writeHead is not a function` and `req.on is not a function`.
 */
import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { validateToken } from "@twiggy/services";
import { buildMcpServer } from "@/lib/mcp/server";
import type { McpUser } from "@/lib/mcp/tools/types";

async function resolveUser(req: Request): Promise<McpUser | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  if (!token) return null;
  const user = await validateToken(token);
  if (!user) return null;
  return { id: user.id, lat: user.lat, lng: user.lng };
}

async function handleMcp(req: Request): Promise<Response> {
  const user = await resolveUser(req);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = buildMcpServer(user);
  await server.connect(transport);
  return transport.handleRequest(req);
}

export async function POST(req: Request) {
  return handleMcp(req);
}

export async function GET(req: Request) {
  return handleMcp(req);
}

export async function DELETE(req: Request) {
  return handleMcp(req);
}
