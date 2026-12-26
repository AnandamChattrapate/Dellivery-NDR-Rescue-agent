import { setTimeout as delay } from 'node:timers/promises';

const PAGE_SIZE = 50;
const FULL_READ_MS = 60 * 60_000;
const PAGE_GAP_MS = 4000; // a full read uses half of the request limit, so that chats can still save
const FIRST_MESSAGE_LIMIT_MS = 30 * 60_000; // client rule: reach the customer within 30 minutes

// Finds new cases in the TMS and starts one chat for each.
export function createPoller({ tms, store, agent, now = Date.now, sleep = delay, log = console.error }) {
  let nextFullRead = 0;

  async function startNew(ndrs, firstRead) {
    for (const ndr of ndrs) {
      if (store.isSeen(ndr.ndr_id)) continue;
      // The first read finds cases that the desk already works on. Leave those alone.
      const tooOld = firstRead && now() - Date.parse(ndr.attempted_at) > FIRST_MESSAGE_LIMIT_MS;
      try {
        // A chat can exist when the service stopped just before markSeen().
        if (!tooOld && !store.hasChat(ndr.ndr_id)) await agent.start(ndr.awb, tms);
        store.markSeen(ndr.ndr_id);
      } catch (error) {
        log(`could not start a chat: ${error.name} ${error.code ?? ''}`); // the next read tries again
      }
    }
  }

  async function readAll(firstRead) {
    for (let page = 1; page; ) {
      const result = await tms.getNdrPage(page);
      await startNew(result.data, firstRead);
      store.saveLastPage(firstRead && result.next_page ? null : lastPageOf(result));
      page = result.next_page;
      if (page) await sleep(PAGE_GAP_MS);
    }
  }

  // New cases are at the end of the list. Cases also leave the list, so a new one can move to an earlier page.
  async function readEnd(from) {
    let result;
    let firstIsNew = false;
    for (let page = from; page; page = result.next_page) {
      result = await tms.getNdrPage(page);
      if (page === from) firstIsNew = result.data.every((n) => !store.isSeen(n.ndr_id));
      await startNew(result.data, false);
    }
    store.saveLastPage(lastPageOf(result));
    for (let page = from - 1; firstIsNew && page > 0; page--) {
      const { data } = await tms.getNdrPage(page);
      firstIsNew = data.every((n) => !store.isSeen(n.ndr_id));
      await startNew(data, false);
    }
  }

  return async function poll() {
    const lastPage = store.lastPage();
    if (lastPage !== null && now() < nextFullRead) return readEnd(lastPage);
    const started = now();
    await readAll(lastPage === null);
    nextFullRead = started + FULL_READ_MS;
  };
}

const lastPageOf = ({ total }) => Math.max(1, Math.ceil(total / PAGE_SIZE));
