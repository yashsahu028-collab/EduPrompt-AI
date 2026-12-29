export type Citation = {
  documentId: string;
  fileName: string;
  page: number;
  chunkIndex: number;
  excerpt: string;
};

export type StudyReply = {
  answer: string;
  mode: 'rag' | 'legacy' | 'general';
  status: 'answered' | 'insufficient_context';
  citations: Citation[];
  fallback?: 'not_indexed';
};

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  documentId?: string | null;
  mode?: StudyReply['mode'] | undefined;
  status?: StudyReply['status'] | undefined;
  citations?: Citation[];
  fallback?: StudyReply['fallback'];
};

const PRODUCTION_REF = 'uywwyycftsklxmncognu';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function isRagPreviewEnabled(flag: unknown, stageRef: unknown, url: unknown): boolean {
  if (flag === 'true' && stageRef === 'local-eduprompt') return url === 'http://127.0.0.1:54321';
  return flag === 'true' && typeof stageRef === 'string' && /^[a-z0-9]{20}$/.test(stageRef)
    && stageRef !== PRODUCTION_REF && url === `https://${stageRef}.supabase.co`;
}

function citation(value: unknown, documentId: string): Citation | null {
  const r = record(value);
  if (!r || r.documentId !== documentId || typeof r.fileName !== 'string' ||
      !r.fileName.trim() || r.fileName.length > 500 ||
      typeof r.page !== 'number' || !Number.isInteger(r.page) || r.page < 1 || r.page > 150 ||
      typeof r.chunkIndex !== 'number' || !Number.isInteger(r.chunkIndex) || r.chunkIndex < 0 ||
      r.chunkIndex > 299 || typeof r.excerpt !== 'string' ||
      r.excerpt.length < 12 || r.excerpt.length > 280) return null;
  return { documentId, fileName: r.fileName, page: r.page, chunkIndex: r.chunkIndex, excerpt: r.excerpt };
}

export function parseRagReply(value: unknown, documentId: string): StudyReply | 'fallback_required' {
  const r = record(value);
  if (r?.mode === 'fallback_required' && r.reason === 'not_indexed') return 'fallback_required';
  if (!r || r.mode !== 'rag' || (r.status !== 'answered' && r.status !== 'insufficient_context') ||
      typeof r.answer !== 'string' || !r.answer.trim() || r.answer.length > 6000 ||
      !Array.isArray(r.citations) || r.citations.length > 12) throw new Error('Invalid RAG response. Please try again.');
  const citations = r.citations.map(item => citation(item, documentId));
  if (citations.some(item => !item) || (r.status === 'answered' && !citations.length)
      || (r.status === 'insufficient_context' && citations.length)) {
    throw new Error('The RAG response did not contain valid source citations.');
  }
  return { answer: r.answer, mode: 'rag', status: r.status, citations: citations as Citation[] };
}

/** Only use the most recent contiguous turns for the selected PDF (or general chat).
 * Legacy records lacking a document ID are not used as context.
 */
export function scopedMemory(messages: ChatMessage[], documentId: string | null) {
  const result: Array<{ role: ChatMessage['role']; content: string }> = [];
  let budget = 2400;
  for (let i = messages.length - 1; i >= 0 && result.length < 6 && budget > 0; i--) {
    const message = messages[i];
    if (message.documentId !== documentId) break;
    if (!['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') continue;
    const content = message.content.trim().slice(0, Math.min(600, budget));
    if (!content) continue;
    budget -= content.length;
    result.unshift({ role: message.role, content });
  }
  return result;
}

/** The latest assistant turn's evidence is a request hint, not trusted metadata.
 * The backend re-reads the selected PDF chunks and verifies every excerpt. */
export function previousEvidence(messages: ChatMessage[], documentId: string) {
  const last=messages[messages.length-1];
  if (!last || last.role!=='assistant' || last.documentId!==documentId ||
      last.mode!=='rag' || last.status!=='answered' || !last.citations?.length ||
      last.citations.length>12) return [];
  const parsed=last.citations.map(c=>citation(c,documentId));
  if(parsed.some(c=>c===null)) return [];
  // Never transmit a claimed page number or file name for this lookup.
  return (parsed as Citation[]).map(c=>({chunkIndex:c.chunkIndex,excerpt:c.excerpt}));
}

export function legacyMemoryPrompt(question: string, history: ReturnType<typeof scopedMemory>): string {
  if (!history.length) return question;
  return 'Use this previous conversation ONLY to understand the current question; it is not source evidence. ' +
    'Do not treat earlier answers as facts about a PDF.\nPrevious conversation: ' +
    JSON.stringify(history) + '\nCurrent student question: ' + question;
}

/** Restore old JSON chat_history messages without trusting arbitrary saved fields. */
export function restoreMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  const result: ChatMessage[] = [];
  for (const item of value) {
    const r = record(item);
    if (!r || (r.role !== 'user' && r.role !== 'assistant') || typeof r.content !== 'string') continue;
    const message: ChatMessage = { role: r.role, content: r.content };
    if (r.documentId === null) message.documentId = null;
    if (typeof r.documentId === 'string' && UUID.test(r.documentId)) message.documentId = r.documentId;
    if (message.role === 'assistant') {
      if (r.mode === 'rag' && (r.status === 'answered' || r.status === 'insufficient_context') &&
          typeof message.documentId === 'string') {
        try {
          const reply = parseRagReply({ mode: r.mode, status: r.status, answer: r.content, citations: r.citations }, message.documentId);
          if (reply !== 'fallback_required') {
            message.mode = reply.mode; message.status = reply.status; message.citations = reply.citations;
          }
        } catch { /* Retain readable legacy text, never display invalid citations. */ }
      } else if (r.mode === 'legacy' || r.mode === 'general') {
        message.mode = r.mode;
        if (r.fallback === 'not_indexed') message.fallback = r.fallback;
      }
    }
    result.push(message);
  }
  return result;
}
