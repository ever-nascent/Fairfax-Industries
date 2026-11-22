// Requests to deadlock.wiki, paced (Oct 16: his first startup check sent ~50 page requests back to back; the wiki timed one out and
// then answered 403). One request at a time with WIKI_GAP_MS between them, and a refused, overloaded or timed-out request waits and
// tries again (RETRY_WAITS_MS, longer when the wiki says Retry-After). Hands back the Response; the caller checks `ok`.
const { setTimeout: sleep } = require('node:timers/promises');

const WIKI_GAP_MS = Number(process.env.WIKI_GAP_MS ?? 1000);
const RETRY_WAITS_MS = (process.env.WIKI_RETRY_WAITS_MS ?? '10000,30000').split(',').map(Number);
const RETRY_STATUSES = new Set([403, 429, 500, 502, 503, 504]);

let lastRequestAt = 0;

// Waits until WIKI_GAP_MS has passed since the last request, then marks this one as the last.
async function waitForTurn() {
  const waitMs = lastRequestAt + WIKI_GAP_MS - Date.now();
  if (waitMs > 0) await sleep(waitMs);
  lastRequestAt = Date.now();
}

// One request: { response } when the wiki answered, { fetchError } when it didn't.
async function fetchOnce(url, userAgent, timeoutMs) {
  try {
    const response = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(timeoutMs) });
    return { response, fetchError: null };
  } catch (error) {
    return { response: null, fetchError: error };
  }
}

// The wiki's Response for `url`. After the last retry it hands back the refused Response, or throws if the wiki never answered.
async function wikiFetch(url, { userAgent, timeoutMs = 60_000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    await waitForTurn();
    const { response, fetchError } = await fetchOnce(url, userAgent, timeoutMs);
    if (response && !RETRY_STATUSES.has(response.status)) return response;
    if (attempt >= RETRY_WAITS_MS.length) {
      if (response) return response;
      throw fetchError;
    }

    const retryAfterMs = Number(response?.headers.get('retry-after')) * 1000;
    const pauseMs = Math.max(RETRY_WAITS_MS[attempt], Number.isFinite(retryAfterMs) ? retryAfterMs : 0);
    await response?.body?.cancel().catch(() => {});
    const whatHappened = response ? `answered ${response.status}` : `didn't answer (${fetchError.message})`;
    console.log(`  deadlock.wiki ${whatHappened}; trying again in ${Math.round(pauseMs / 1000)} s`);
    await sleep(pauseMs);
  }
}

module.exports = { wikiFetch, WIKI_GAP_MS };
