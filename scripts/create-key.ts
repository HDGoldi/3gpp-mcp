/**
 * CLI helper to issue 3gpp-mcp API keys.
 *
 * Usage: npm run create-key -- <user_label>
 * Example: npm run create-key -- jan
 *
 * Generates a `3gpp_sk_` + 32 random hex chars token, stores the SHA-256
 * hash in Supabase api_keys, and prints the key once (never stored raw).
 */

import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY"
  );
  process.exit(1);
}

const userLabel = process.argv[2];
if (!userLabel) {
  console.error("Usage: npm run create-key -- <user_label>");
  console.error("Example: npm run create-key -- jan");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function createKey(label: string): Promise<void> {
  // Generate token: 3gpp_sk_ + 32 random hex chars (128 bits of entropy)
  const rawHex = randomBytes(32).toString("hex");
  const rawToken = `3gpp_sk_${rawHex}`;

  // SHA-256 hash for storage
  const hash = createHash("sha256").update(rawToken).digest("hex");
  const hashPrefix = hash.slice(0, 16);

  // Insert into api_keys
  const { data, error } = await supabase
    .from("api_keys")
    .insert({ key_hash: hash, user_label: label })
    .select("id")
    .single();

  if (error || !data) {
    console.error("Failed to create API key:", error?.message ?? "unknown error");
    process.exit(1);
  }

  const rowId = (data as { id: string }).id;

  // Print the key in the spec-mandated box format
  const line = "═".repeat(62);
  const pad = (s: string, width: number) => s + " ".repeat(Math.max(0, width - s.length));

  console.log(`╔${line}╗`);
  console.log(`║  ${pad("3gpp-mcp API Key Created", 60)}║`);
  console.log(`║  ${pad(`User: ${label}`, 60)}║`);
  console.log(`║  ${pad("Key (copy now — not stored, will not be shown again):", 60)}║`);
  console.log(`║  ${pad("", 60)}║`);
  console.log(`║  ${pad(rawToken, 60)}║`);
  console.log(`║  ${pad("", 60)}║`);
  console.log(`║  ${pad('Add to ~/.claude/settings.json:', 60)}║`);
  console.log(`║  ${pad(`"Authorization": "Bearer ${rawToken.slice(0, 20)}..."`, 60)}║`);
  console.log(`╠${line}╣`);
  console.log(`║  ${pad(`SHA-256 stored: ${hashPrefix}...`, 60)}║`);
  console.log(`║  ${pad(`Row ID: ${rowId}`, 60)}║`);
  console.log(`╚${line}╝`);
}

createKey(userLabel).catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
