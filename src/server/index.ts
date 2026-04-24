/**
 * 3gpp-mcp MCP server entry point.
 *
 * Transport: Streamable HTTP (MCP spec 2025-03-26)
 * Auth: per-user Bearer tokens, SHA-256 hashed, stored in Supabase api_keys
 */

import http from "node:http";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { validateAuth } from "./auth.js";
import { findSpecClause } from "./tools/findSpecClause.js";
import { listSpecs } from "./tools/listSpecs.js";
import { normalizeSpecId } from "../ingest/pipeline.js";

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const PORT = parseInt(process.env.PORT ?? "3000", 10);

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !OPENAI_API_KEY) {
  console.error(
    "Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY"
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

// ---------------------------------------------------------------------------
// MCP server factory
// ---------------------------------------------------------------------------

/**
 * Create a new McpServer instance with both tools registered.
 * A new instance is created per request in stateless mode.
 */
function createMcpServer(apiKeyId: string | null): McpServer {
  const server = new McpServer({
    name: "3gpp-mcp",
    version: "0.1.0",
  });

  // Tool 1: find_spec_clause
  server.tool(
    "find_spec_clause",
    "Search 3GPP specifications for verbatim clauses matching a natural-language question or exact spec citation (e.g. 'TS 29.274 section 7.2.3'). Use for any question about protocol behavior, compliance requirements, or spec text. Returns exact verbatim text with spec ID, release, section number, page, and a pre-formatted citation string ready to paste into emails or reports.",
    {
      query: z
        .string()
        .describe(
          "Natural-language question about 3GPP protocol behavior, or an exact spec citation like 'TS 29.274 section 7.2.3'. Include the protocol name and action (e.g., 'GTPv2-C S-GW Delete Session Request handling')."
        ),
      top_k: z
        .number()
        .int()
        .min(1)
        .max(20)
        .default(3)
        .describe(
          "Number of results to return. Default 3. Increase to 5-10 when you want broader coverage of a topic across multiple sections."
        ),
    },
    async ({ query, top_k }) => {
      // Normalize spec ID references in query before search
      const normalizedQuery = query.replace(
        /(?:TS\s*)?(\d{2,3}\.\d{3})/gi,
        (match) => normalizeSpecId(match)
      );

      const result = await findSpecClause(
        normalizedQuery,
        top_k ?? 3,
        supabase,
        openai,
        apiKeyId
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // Tool 2: list_specs
  server.tool(
    "list_specs",
    "List all 3GPP specifications currently indexed in the corpus. Use to check corpus coverage before a specific query, or when find_spec_clause returns low-confidence results. Shows spec ID, title, release version, chunk count, and when each spec was last ingested.",
    {},
    async () => {
      try {
        const specs = await listSpecs(supabase);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(specs, null, 2),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: "Failed to list specs. Try again.",
                detail: err instanceof Error ? err.message : String(err),
              }),
            },
          ],
        };
      }
    }
  );

  return server;
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

const httpServer = http.createServer(async (req, res) => {
  // Health check
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", service: "3gpp-mcp" }));
    return;
  }

  // All MCP requests go to /mcp
  if (req.url !== "/mcp" && req.url !== "/") {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  // Authenticate
  const authResult = await validateAuth(req, supabase);
  if (!authResult.ok) {
    res.writeHead(authResult.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: authResult.message }));
    return;
  }

  const apiKeyId = authResult.apiKeyId;

  // Create a stateless transport per request
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode
  });

  const mcpServer = createMcpServer(apiKeyId);

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    console.error("MCP request error:", err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Internal server error" }));
    }
  } finally {
    // Clean up transport after request completes
    res.on("finish", () => {
      transport.close().catch(() => {});
    });
  }
});

httpServer.listen(PORT, () => {
  console.log(`3gpp-mcp server listening on port ${PORT}`);
});

// Graceful shutdown
process.on("SIGTERM", () => {
  httpServer.close(() => {
    console.log("Server shut down");
    process.exit(0);
  });
});
