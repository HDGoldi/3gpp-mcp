export interface Config {
  supabaseUrl: string;
  supabaseServiceKey: string;
  openaiApiKey: string;
  port: number;
}

export function loadConfig(): Config {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;
  if (!supabaseUrl || !supabaseServiceKey || !openaiApiKey) {
    throw new Error('Missing required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY');
  }
  const port = parseInt(process.env.PORT || '3000', 10);
  if (isNaN(port)) throw new Error('PORT must be a valid number');
  return { supabaseUrl, supabaseServiceKey, openaiApiKey, port };
}
