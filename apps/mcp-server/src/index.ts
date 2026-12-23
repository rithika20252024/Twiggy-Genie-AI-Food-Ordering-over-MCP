import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { validateToken } from "@twiggy/services";
import { prisma } from "@twiggy/db";
import { buildMcpServer } from "./server";
import { startSimulator } from "./simulator";
import type { McpUser } from "./tools/types";

const PORT = Number(process.env.MCP_PORT ?? 3001);

const app = express();
app.use(cors());
app.use(express.json());

// ---------------------------------------------------------------------------
// Health probe (no auth)
// ---------------------------------------------------------------------------
app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", service: "twiggy-mcp", time: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Bearer-token auth, scoped to /mcp
// ---------------------------------------------------------------------------
app.all(
  "/mcp",
  async (req: Request, res: Response, next: NextFunction) => {
    if (!["POST", "GET", "DELETE"].includes(req.method)) {
      res.status(405).json({ error: "method not allowed" });
      return;
    }

    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ")
      ? header.slice("Bearer ".length).trim()
      : "";

    if (!token) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    try {
      const user = await validateToken(token);
      if (!user) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      res.locals.user = { id: user.id, lat: user.lat, lng: user.lng };
      next();
    } catch (err) {
      next(err);
    }
  }
);

// ---------------------------------------------------------------------------
// MCP endpoint — stateless Streamable HTTP
// ---------------------------------------------------------------------------
app.post("/mcp", async (req: Request, res: Response) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = buildMcpServer(res.locals.user as McpUser);

  res.on("close", () => {
    void transport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

// Stateless mode has no SSE session stream, so these verbs are unsupported —
// the routes stay present per the MCP contract.
app.get("/mcp", (_req: Request, res: Response) => {
  res.status(405).json({ error: "method not allowed" });
});

app.delete("/mcp", (_req: Request, res: Response) => {
  res.status(405).json({ error: "method not allowed" });
});

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (process.env.NODE_ENV !== "production") {
    console.error(err);
  }
  res.status(500).json({ error: "internal server error" });
});

// ---------------------------------------------------------------------------
// Startup / shutdown
// ---------------------------------------------------------------------------
const httpServer = app.listen(PORT, () => {
  console.log(`Twiggy MCP server listening on http://localhost:${PORT}/mcp`);
  startSimulator();
});

async function shutdown() {
  httpServer.close();
  await prisma.$disconnect().catch(() => undefined);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
