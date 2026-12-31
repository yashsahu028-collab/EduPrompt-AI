// Per-tab UX guard. Authorization and quota enforcement belong on the server.
const active = new Set<string>();
const recent = new Map<string, number[]>();

export async function guardedCall<T>(
  user: string, payload: unknown, signal: AbortSignal | undefined,
  invoke: (signal: AbortSignal) => Promise<T>, timeoutMs = 75000
): Promise<T> {
  const key = JSON.stringify([user, payload]);
  if (active.has(key)) throw new Error('This request is already running.');
  const now = Date.now();
  for (const [id, times] of recent) {
    if (times[times.length-1] <= now-60000) recent.delete(id);
  }
  const times = (recent.get(user) ?? []).filter(time => time > now-60000);
  if (times.length >= 12) throw new Error('Too many AI requests. Please wait a minute.');
  if (signal?.aborted) throw new Error('AI request cancelled.');
  active.add(key);
  recent.set(user,[...times,now]);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer = setTimeout(cancel,timeoutMs);
  try {
    const result = await invoke(controller.signal);
    controller.signal.throwIfAborted();
    return result;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(signal?.aborted ? 'AI request cancelled.' : 'AI request timed out. Please try again.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
    active.delete(key);
  }
}
