import type { SupabaseClient } from '@supabase/supabase-js';
import type { SearchResult, ToolError, GetSpecSectionResponse } from '../../shared/types.js';
import { normalizeSpecId } from '../../shared/normalize.js';

const MAX_RESULTS = 10;

export async function getSpecSection(
  specId: string,
  release: string,
  sectionNumber: string,
  supabase: SupabaseClient,
): Promise<GetSpecSectionResponse | ToolError> {
  const normalized = normalizeSpecId(specId);

  const { data, error } = await supabase
    .from('spec_chunks')
    .select('spec_id, release, section_number, section_title, page_start, verbatim_text')
    .eq('spec_id', normalized)
    .eq('release', release)
    .like('section_number', `${sectionNumber}%`)
    .order('section_number')
    .limit(MAX_RESULTS + 1);

  if (error) {
    return { error: 'Database query failed. Try again.', code: 'DB_ERROR' };
  }

  if (!data || data.length === 0) {
    return {
      error: `Section "${sectionNumber}" not found in ${normalized} Rel-${release}. Try find_spec_clause() for semantic search or list_specs() to verify coverage.`,
      code: 'NOT_FOUND',
    };
  }

  const truncated = data.length > MAX_RESULTS;
  const chunks = data.slice(0, MAX_RESULTS);

  const results: SearchResult[] = chunks.map((r) => ({
    spec_id: r.spec_id,
    release: r.release,
    section_number: r.section_number,
    section_title: r.section_title ?? '',
    page_start: r.page_start,
    verbatim_text: r.verbatim_text,
    citation: `${r.spec_id} §${r.section_number} (Rel-${r.release})`,
    score: 1.0,
  }));

  const response: GetSpecSectionResponse = { results };
  if (truncated) {
    response.truncated = true;
    response.note = `First ${MAX_RESULTS} of ${data.length - 1}+ sections returned. Use a more specific section_number prefix.`;
  }

  return response;
}
