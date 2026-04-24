import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { hashToken } from '../server/auth.js';
import { loadConfig } from '../shared/config.js';

const label = process.argv[2];
if (!label) {
  console.error('Usage: npm run create-key -- <user_label>');
  process.exit(1);
}

const config = loadConfig();
const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey);

const token = `3gpp_sk_${crypto.randomBytes(32).toString('hex')}`;
const keyHash = hashToken(token);

const { data, error } = await supabase
  .from('api_keys')
  .insert({ key_hash: keyHash, user_label: label })
  .select('id')
  .single();

if (error || !data) {
  console.error('Failed to insert key:', error?.message ?? 'unknown error');
  process.exit(1);
}

const hashPrefix = keyHash.slice(0, 12);

console.log(`
╔══════════════════════════════════════════════════════════════╗
║  3gpp-mcp API Key Created                                    ║
║  User: ${label.padEnd(53)}║
║  Key (copy now — not stored, will not be shown again):       ║
║                                                              ║
║  ${token.padEnd(57)}║
║                                                              ║
║  Add to ~/.claude/settings.json:                             ║
║  "Authorization": "Bearer 3gpp_sk_xxxx..."                  ║
╠══════════════════════════════════════════════════════════════╣
║  SHA-256 stored: ${hashPrefix}...${' '.repeat(40 - hashPrefix.length)}║
║  Row ID: ${data.id.padEnd(51)}║
╚══════════════════════════════════════════════════════════════╝
`);
