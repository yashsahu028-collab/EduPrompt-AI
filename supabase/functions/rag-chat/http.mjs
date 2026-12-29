import { DIMENSIONS, EMBEDDING_MODEL, RequestError, keywordPatterns, MAX_KEYWORD_CANDIDATES } from './core.mjs';

const PRODUCTION_REF = 'uywwyycftsklxmncognu';
const MODEL = 'gemini-3.5-flash-lite';
const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta/models/';

export async function fetchJson(url, init, fetcher=fetch, timeout=20_000) {
  let response;
  try { response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) }); }
  catch (err) {
    throw new RequestError(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 504 : 502,
      'The upstream service could not be reached. Please try again.');
  }
  if (!response.ok) {
    if (response.status === 429) throw new RequestError(429, 'AI usage limit reached. Please try again later.');
    if (response.status === 401 || response.status === 403) throw new RequestError(403, 'An upstream authorization check failed.');
    throw new RequestError(502, 'An upstream service returned an error.');
  }
  try { return await response.json(); }
  catch { throw new RequestError(502, 'An upstream service returned invalid JSON.'); }
}

export function geminiProvider(apiKey, fetcher=fetch) {
  const post = (model, method, body, timeout) => fetchJson(GOOGLE + model + ':' + method, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body)
  }, fetcher, timeout);
  return {
    async embed(text) {
      const result = await post(EMBEDDING_MODEL, 'embedContent', { model: 'models/' + EMBEDDING_MODEL,
        content: { parts: [{ text }] }, outputDimensionality: DIMENSIONS }, 15_000);
      return result?.embedding?.values;
    },
    async generate(body) {
      const result = await post(MODEL, 'generateContent', body, 35_000);
      const candidate = result?.candidates?.[0];
      if (candidate?.finishReason !== 'STOP') throw new RequestError(502, 'The AI response was incomplete or blocked.');
      const parts = candidate?.content?.parts;
      if (!Array.isArray(parts)) throw new RequestError(502, 'The AI response was empty.');
      const text = parts.filter(p => p?.thought !== true && typeof p?.text === 'string').map(p => p.text).join('');
      if (text.length > 30_000) throw new RequestError(502, 'The AI response exceeded the limit.');
      try { return JSON.parse(text); }
      catch { return null; } // Core fails closed with an abstention, not uncited output.
    },
  };
}

/** Staging only: requires an explicitly matching non-production project ref. */
export function stagingEnabled(config) {
  // Local Supabase Edge Runtime uses the internal Docker gateway, never a hosted project.
  if (config.stageRef === 'local-eduprompt') return config.enabled === 'true' &&
    config.supabaseUrl === 'http://kong:8000' && Boolean(config.anonKey && config.geminiKey);
  return config.enabled === 'true' && /^[a-z0-9]{20}$/.test(config.stageRef || '') &&
    config.stageRef !== PRODUCTION_REF &&
    config.supabaseUrl === `https://${config.stageRef}.supabase.co` &&
    Boolean(config.anonKey && config.geminiKey);
}

export function createDependencies(config, fetcher=fetch) {
  const enabled = stagingEnabled(config);
  const { supabaseUrl, anonKey, geminiKey } = config;
  const provider = geminiProvider(geminiKey, fetcher);
  const authHeaders = token => ({ apikey: anonKey, Authorization: token, 'Content-Type': 'application/json' });
  const rpc = (name, token, args) => fetchJson(supabaseUrl + '/rest/v1/rpc/' + name,
    { method: 'POST', headers: authHeaders(token), body: JSON.stringify(args) }, fetcher, 10_000);
  return {
    enabled,
    async authenticate(token) {
      // Validate the bearer with Auth; don't trust claims supplied by the client.
      try {
        const user = await fetchJson(supabaseUrl + '/auth/v1/user', { headers: authHeaders(token) }, fetcher, 10_000);
        return user?.id ? { id: user.id } : null;
      } catch (err) {
        if (err instanceof RequestError && err.status === 403) return null;
        throw err;
      }
    },
    async getDocument(token, id) {
      const rows = await rpc('rag_chat_document_v2', token, { p_document_id: id });
      if (!Array.isArray(rows)) throw new RequestError(502, 'Invalid document status response.');
      if (rows.length === 0) return null;
      const row = rows[0];
      if (rows.length !== 1 || row.document_id !== id || typeof row.file_name !== 'string' ||
          typeof row.indexed !== 'boolean') throw new RequestError(502, 'Invalid document status response.');
      return { id, fileName: row.file_name, mimeType: row.mime_type, indexed: row.indexed };
    },
    embed: provider.embed,
    async retrieve(token, id, embedding, limit) {
      return rpc('rag_chat_retrieve_v2', token, { p_document_id: id, p_query: JSON.stringify(embedding), p_limit: limit });
    },
    async getCitationChunks(token,id,userId,indices) {
      if (!Array.isArray(indices) || !indices.length || indices.length>12 ||
          indices.some(i=>!Number.isInteger(i)||i<0||i>299))
        throw new RequestError(400,'Invalid citation references.');
      const params=new URLSearchParams({
        select:'document_id,user_id,page_number,chunk_index,content',
        document_id:'eq.'+id,
        user_id:'eq.'+userId,
        embedding_model:'eq.'+EMBEDDING_MODEL,
        chunk_index:'in.('+indices.join(',')+')',
        limit:'12'
      });
      return fetchJson(supabaseUrl+'/rest/v1/document_chunks?'+params.toString(),
        {headers:authHeaders(token)},fetcher,10_000);
    },
    async keywordSearch(token,id,userId,terms) {
      const patterns=keywordPatterns(terms);
      if (!patterns.length) return [];
      const params=new URLSearchParams({
        select:'document_id,user_id,page_number,chunk_index,content',
        document_id:'eq.'+id,
        user_id:'eq.'+userId,
        embedding_model:'eq.'+EMBEDDING_MODEL,
        or:'('+patterns.map(pattern=>'content.ilike.*'+pattern+'*').join(',')+')',
        order:'chunk_index.asc',limit:String(MAX_KEYWORD_CANDIDATES)
      });
      return fetchJson(supabaseUrl+'/rest/v1/document_chunks?'+params.toString(),
        {headers:authHeaders(token)},fetcher,10_000);
    },
    generate: provider.generate,
  };
}
