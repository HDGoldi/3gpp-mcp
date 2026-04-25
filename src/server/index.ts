import express from 'express';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { loadConfig } from '../shared/config.js';
import { extractBearerToken, validateTokenCached } from './auth.js';
import { rateLimitMiddleware } from './rateLimit.js';
import { findSpecClause } from './tools/findSpecClause.js';
import { listSpecs } from './tools/listSpecs.js';
import { getSpecSection } from './tools/getSpecSection.js';
import { logQuery } from './tools/queryLog.js';
import type { ToolError } from '../shared/types.js';

const TOOL_DESCRIPTIONS = {
  find_spec_clause:
    "Search 3GPP specifications for verbatim clauses matching a natural-language question or exact spec citation (e.g. 'TS 29.274 section 7.2.3'). Use for any question about protocol behavior, compliance requirements, or spec text. Returns exact verbatim text with spec ID, release, section number, page, and a pre-formatted citation string ready to paste into emails or reports.",
  list_specs:
    'List all 3GPP specifications currently indexed in the corpus. Use to check corpus coverage before a specific query, or when find_spec_clause returns low-confidence results. Shows spec ID, title, release version, chunk count, and when each spec was last ingested.',
  get_spec_section:
    'Retrieve verbatim text for a specific 3GPP spec section by exact spec ID, release, and section number prefix. No embedding call — direct database lookup. Use when you know the exact section (e.g., "7.2.3") and want verbatim text without semantic search. Prefix matching: "7.2" returns 7.2, 7.2.1, 7.2.2, etc.',
} as const;

const PARAM_DESCRIPTIONS = {
  query:
    "Natural-language question about 3GPP protocol behavior, or an exact spec citation like 'TS 29.274 section 7.2.3'. Include the protocol name and action (e.g., 'GTPv2-C S-GW Delete Session Request handling').",
  top_k:
    'Number of results to return. Default 3. Increase to 5-10 when you want broader coverage of a topic across multiple sections.',
} as const;

function isToolError(v: unknown): v is ToolError {
  return typeof v === 'object' && v !== null && 'code' in v && 'error' in v;
}

const config = loadConfig();
const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey);
const app = express();

// AUTH-03: Session cap constant
const MAX_SESSIONS = 100;

app.use(express.json()); // C1: Parse JSON request bodies

// Store transports and session metadata
const transports = new Map<string, StreamableHTTPServerTransport>();
const sessionKeyIds = new Map<string, string>(); // session → api_key_id
const sessionLastActivity = new Map<string, number>();

// M4: Session TTL cleanup (30 min)
setInterval(() => {
  const now = Date.now();
  for (const [id, ts] of sessionLastActivity) {
    if (now - ts > 30 * 60 * 1000) {
      transports.get(id)?.close();
      transports.delete(id);
      sessionKeyIds.delete(id);
      sessionLastActivity.delete(id);
    }
  }
}, 60_000);

function createServer(keyId: string): Server {
  const server = new Server(
    { name: '3gpp-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'find_spec_clause',
        description: TOOL_DESCRIPTIONS.find_spec_clause,
        inputSchema: {
          type: 'object' as const,
          properties: {
            query: { type: 'string', description: PARAM_DESCRIPTIONS.query },
            top_k: { type: 'number', description: PARAM_DESCRIPTIONS.top_k },
            release: { type: 'string', description: 'Optional: scope results to a specific release version, e.g. "19.4.0"' },
            spec_id: { type: 'string', description: 'Optional: scope results to a specific spec, e.g. "TS 29.274" or "TS29274"' },
          },
          required: ['query'],
        },
      },
      {
        name: 'list_specs',
        description: TOOL_DESCRIPTIONS.list_specs,
        inputSchema: { type: 'object' as const, properties: {} },
      },
      {
        name: 'get_spec_section',
        description: TOOL_DESCRIPTIONS.get_spec_section,
        inputSchema: {
          type: 'object' as const,
          properties: {
            spec_id: { type: 'string', description: 'Spec ID, e.g. "TS 29.274" or "TS29274"' },
            release: { type: 'string', description: 'Release version, e.g. "19.4.0"' },
            section_number: { type: 'string', description: 'Section number or prefix, e.g. "7.2.3" for exact or "7.2" for all subsections' },
          },
          required: ['spec_id', 'release', 'section_number'],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    if (name === 'find_spec_clause') {
      const query = (args?.query as string) ?? '';
      const topK = (args?.top_k as number) ?? 3;
      const release = args?.release as string | undefined;
      const specId = args?.spec_id as string | undefined;
      const options = (release || specId) ? { release, spec_id: specId } : undefined;
      const result = await findSpecClause(query, topK, supabase, config.openaiApiKey, options);

      if (isToolError(result)) {
        logQuery(supabase, query, null, false, keyId, null);
        return { content: [{ type: 'text', text: result.error }], isError: true };
      }

      logQuery(supabase, query, result.results, result.corpus_miss, keyId, result.max_score);

      const payload: Record<string, unknown> = {
        results: result.results,
        corpus_miss: result.corpus_miss,
        max_score: result.max_score,
      };
      if (result._warn) payload._warn = result._warn;
      if (result.suggestion) payload.suggestion = result.suggestion;

      return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
    }

    if (name === 'list_specs') {
      const specs = await listSpecs(supabase);
      return { content: [{ type: 'text', text: JSON.stringify(specs, null, 2) }] };
    }

    if (name === 'get_spec_section') {
      const specId = (args?.spec_id as string) ?? '';
      const release = (args?.release as string) ?? '';
      const sectionNumber = (args?.section_number as string) ?? '';
      const result = await getSpecSection(specId, release, sectionNumber, supabase);
      if (isToolError(result)) {
        return { content: [{ type: 'text', text: result.error }], isError: true };
      }
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }

    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  });

  return server;
}

// VAL-04: Health check — before auth middleware, no auth required
app.get('/health', (_req, res) => {
  res.json({ ok: true, sessions: transports.size });
});

// Auth middleware — C2: store keyId for downstream use
app.use('/mcp', async (req, res, next) => {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }
  const { valid, keyId } = await validateTokenCached(token, supabase);
  if (!valid) {
    res.status(401).json({ error: 'Invalid or revoked API key' });
    return;
  }
  res.locals.keyId = keyId;
  next();
});

// AUTH-01: Per-key rate limiting (60 req/min fixed window)
app.use('/mcp', rateLimitMiddleware);

// Handle POST /mcp — main MCP endpoint
app.post('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  let transport: StreamableHTTPServerTransport;

  if (sessionId && transports.has(sessionId)) {
    transport = transports.get(sessionId)!;
    sessionLastActivity.set(sessionId, Date.now());
  } else if (!sessionId) {
    // AUTH-03: Session cap -- reject new sessions when at capacity
    if (transports.size >= MAX_SESSIONS) {
      res.status(503).json({ error: 'Server at capacity. Try again later.' });
      return;
    }
    const keyId = res.locals.keyId as string;
    transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
    const server = createServer(keyId);
    await server.connect(transport);
    if (transport.sessionId) {
      transports.set(transport.sessionId, transport);
      sessionKeyIds.set(transport.sessionId, keyId);
      sessionLastActivity.set(transport.sessionId, Date.now());
      transport.onclose = () => {
        if (transport.sessionId) {
          transports.delete(transport.sessionId);
          sessionKeyIds.delete(transport.sessionId);
          sessionLastActivity.delete(transport.sessionId);
        }
      };
    }
  } else {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  await transport.handleRequest(req, res, req.body);
});

// Handle GET /mcp — SSE stream for server-initiated messages
app.get('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports.has(sessionId)) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  sessionLastActivity.set(sessionId, Date.now());

  // D-11: SSE keep-alive to prevent Railway 60s proxy timeout
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keep-alive\n\n');
    }
  }, 30_000);
  res.on('close', () => clearInterval(keepAlive));

  await transports.get(sessionId)!.handleRequest(req, res);
});

// Handle DELETE /mcp — session termination
app.delete('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports.has(sessionId)) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  const transport = transports.get(sessionId)!;
  await transport.close();
  transports.delete(sessionId);
  sessionKeyIds.delete(sessionId);
  sessionLastActivity.delete(sessionId);
  res.status(200).json({ ok: true });
});

// Testability exports — used by src/server/index.test.ts
export { app, transports, MAX_SESSIONS };

// Only start listening when not running under Vitest
if (!process.env.VITEST) {
  app.listen(config.port, async () => {
    console.log(`3gpp-mcp server listening on port ${config.port}`);

    // OBS-03: Verify query_logs write capability at startup
    try {
      const { data, error } = await supabase
        .from('query_logs')
        .insert({ query_text: '__startup_probe__', results: null, corpus_miss: false, api_key_id: null, max_score: null })
        .select('id')
        .single();
      if (error || !data) throw new Error(error?.message ?? 'no data returned');
      await supabase.from('query_logs').delete().eq('id', data.id);
      console.log('[OBS-03] query_logs write check: OK');
    } catch (err) {
      console.warn(`[OBS-03] WARNING: query_logs write check FAILED — query logging may be broken: ${err instanceof Error ? err.message : err}`);
    }
  });
}
