/**
 * /api/mcp — Twiggy Genie MCP endpoint (Streamable HTTP, stateless)
 *
 * Runs entirely inside Next.js / Vercel Functions — no separate MCP server
 * process or Railway deployment needed. The Bearer token is validated against
 * the same @twiggy/services functions used by every other route.
 *
 * MCP clients must send:
 *   Authorization: Bearer <token>
 *   Accept: application/json, text/event-stream
 */
import { NextResponse } from "next/server";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { validateToken } from "@twiggy/services";
import { buildMcpServer } from "@/lib/mcp/server";
import type { McpUser } from "@/lib/mcp/tools/types";

// ── auth helper ────────────────────────────────────────────────────────────

async function resolveUser(req: Request): Promise<McpUser | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const user = await validateToken(token);
  if (!user) return null;
  return { id: user.id, lat: user.lat, lng: user.lng };
}

// ── POST /api/mcp ─────────────────────────────────────────────────────────

export async function POST(req: Request) {
  const user = await resolveUser(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json();

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = buildMcpServer(user);

  // Convert to Node-style req/res using a simple in-process response capture
  // Next.js App Router gives us a Request/Response; the SDK transport expects
  // an http.IncomingMessage-like interface. We use the SDK's built-in
  // handleRequest(request, response, body) overload that accepts plain objects.
  return new Promise<Response>((resolve) => {
    const chunks: Buffer[] = [];
    let statusCode = 200;
    const headers: Record<string, string> = {};

    // Minimal shim — the SDK writes to this and we forward to Next Response
    const res = {
      statusCode,
      setHeader(key: string, val: string) { headers[key] = val; },
      getHeader(key: string) { return headers[key]; },
      write(chunk: Buffer | string) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        const body = Buffer.concat(chunks);
        resolve(
          new Response(body, {
            status: statusCode,
            headers: {
              "content-type": headers["content-type"] ?? "application/json",
              ...headers,
            },
          })
        );
      },
    };

    // Minimal req shim
    const reqShim = {
      method: "POST",
      headers: Object.fromEntries(req.headers.entries()),
      body,
    };

    server
      .connect(transport)
      .then(() => transport.handleRequest(reqShim as any, res as any, body))
      .catch((err) => {
        console.error("[mcp] transport error:", err);
        resolve(NextResponse.json({ error: "internal server error" }, { status: 500 }));
      });
  });
}

// ── GET /api/mcp — stateless mode has no SSE session ─────────────────────

export async function GET(req: Request) {
  const user = await resolveUser(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ error: "method not allowed" }, { status: 405 });
}

export async function DELETE(req: Request) {
  const user = await resolveUser(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ error: "method not allowed" }, { status: 405 });
}
