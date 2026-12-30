// SSE parser used on both sides of the staging boundary. No partial JSON parsing.
export async function* readSse(stream, { maxBytes = 524288 } = {}) {
  if (!stream) throw new Error('Response stream is missing.');
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '', bytes = 0, data = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (!done) {
        bytes += value.byteLength;
        if (bytes > maxBytes) throw new Error('Response stream exceeded its size limit.');
        buffer += decoder.decode(value, { stream: true });
      } else buffer += decoder.decode();
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (!line) {
          if (data.length) { const event = data.join('\n'); data = []; yield JSON.parse(event); }
        } else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (done) {
        if (buffer.trim() || data.length) throw new Error('Response stream ended mid-event.');
        break;
      }
    }
  } finally {
    // Do not retain an upstream socket after cancellation or malformed data.
    try { await reader.cancel(); } catch { /* Already closed. */ }
    reader.releaseLock();
  }
}
