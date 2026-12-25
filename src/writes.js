import { isDeepStrictEqual } from 'node:util';
import { idempotencyKey } from './tms.js';

// Saves the key before the call, so a retry after a lost response or a restart sends the same key.
// The count of finished writes is part of the key, so slot A -> B -> A reaches the TMS three times.
// Returns false when the TMS already holds these details.
export async function saveToTms({ store, tms, ndr, action, body }) {
  const earlier = store.writes(ndr.ndr_id).filter((w) => w.action === action && w.status !== 'rejected');
  const last = earlier.at(-1);
  if (last?.status === 'done' && isDeepStrictEqual(last.body, body)) return false;

  const revision = earlier.filter((w) => w.status === 'done').length;
  const key = idempotencyKey(ndr.ndr_id, action, body, revision);
  store.beginWrite({ key, ndrId: ndr.ndr_id, action, body });
  try {
    await tms.write(ndr, action, body, revision);
  } catch (error) {
    // "unknown" means that the TMS may have saved it.
    store.finishWrite(key, error.retryable === false ? 'rejected' : 'unknown');
    throw error;
  }
  store.finishWrite(key, 'done');
  return true;
}
