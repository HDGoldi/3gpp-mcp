import type { SupabaseClient } from '@supabase/supabase-js';
import type { SpecChunk } from '../shared/types.js';

export async function upsertChunks(chunks: SpecChunk[], supabase: SupabaseClient): Promise<void> {
  const batchSize = 50;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize).map((c) => ({
      spec_id: c.spec_id,
      release: c.release,
      section_number: c.section_number,
      section_title: c.section_title,
      page_start: c.page_start,
      verbatim_text: c.verbatim_text,
      embedding: c.embedding,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from('spec_chunks')
      .upsert(batch, { onConflict: 'spec_id,release,section_number' });
    if (error) throw new Error(`Supabase upsert failed: ${error.message}`);
  }
}
