// Fixture-specific smoke checks. These do not establish general RAG accuracy.
export const checks = [
  ['definition', 'What is a data structure?'],
  ['comparison', 'Explain linear and nonlinear data structures.'],
  ['examples', 'Give examples of both.'],
  ['pages', 'Which pages contain this information?'],
  ['refusal', 'Who discovered gravity?'],
];

export function qualityPass(label, reply, previous) {
  if (reply?.mode !== 'rag' || !Array.isArray(reply.citations)) return false;
  const pages = new Set(reply.citations.map(c => c.page));
  if (label === 'refusal') return reply.status === 'insufficient_context' && !pages.size;
  if (reply.status !== 'answered' || !pages.size) return false;
  const text = reply.answer;
  switch (label) {
    case 'definition': return pages.has(1) && /organi[sz]|stor/i.test(text);
    case 'comparison': return pages.has(2) && pages.has(3) && /non[- ]?linear/i.test(text) && /sequen|hierarch/i.test(text);
    case 'examples': return pages.has(4) && /array|stack|queue|linked list/i.test(text) && /tree|graph/i.test(text);
    case 'pages': {
      const prior = new Set(previous?.citations?.map(c => c.page));
      return prior.size === pages.size && [...prior].every(page => pages.has(page));
    }
    default: return false;
  }
}
