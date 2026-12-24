import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSearchTools } from "@/lib/mcp/tools/search";
import { registerCartTools } from "@/lib/mcp/tools/cart";
import { registerOrderTools } from "@/lib/mcp/tools/order";
import { registerHistoryTools } from "@/lib/mcp/tools/history";
import type { McpUser } from "@/lib/mcp/tools/types";

const SERVER_VERSION = "0.1.0";

/**
 * Builds a fresh McpServer with all nine Twiggy tools registered,
 * bound to the authenticated user. One server instance is created per
 * HTTP request (stateless Streamable HTTP), so tool handlers close over
 * the user safely.
 */
export function buildMcpServer(user: McpUser): McpServer {
  const server = new McpServer(
    { name: "twiggy-genie", version: SERVER_VERSION },
    { capabilities: { tools: {}, resources: {}, prompts: {} } }
  );

  registerSearchTools(server, user);
  registerCartTools(server, user);
  registerOrderTools(server, user);
  registerHistoryTools(server, user);

  return server;
}
