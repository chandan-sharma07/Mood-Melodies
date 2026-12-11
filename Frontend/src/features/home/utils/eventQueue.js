/**
 * Pure functions for event queuing and play transition tracking.
 */

export const QUEUE_STORAGE_KEY = "mm_offline_event_queue";

/**
 * Resolves the endedBy label based on reason and seconds listened.
 * Requirement: Next/previous before 30 s listened counts as endedBy "skipped".
 */
export function computeEndedBy(reason, secondsListened = 0) {
  if (reason === "completed") {
    return "completed";
  }
  if (reason === "closed") {
    return "closed";
  }
  if (reason === "next" || reason === "prev" || reason === "skipped" || reason === "switched") {
    return secondsListened < 30 ? "skipped" : "switched";
  }
  return secondsListened < 30 ? "skipped" : "switched";
}

export function addToQueue(queue = [], eventItem) {
  if (!eventItem || !eventItem.userId) {
    return Array.isArray(queue) ? [...queue] : [];
  }
  const item = {
    id: `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: Date.now(),
    ...eventItem,
  };
  // Cap at 100 queued events to prevent storage bloat
  const updated = [...queue, item];
  return updated.slice(-100);
}

export function removeFromQueue(queue = [], itemId) {
  return queue.filter((item) => item.id !== itemId);
}

export function filterQueueByUser(queue = [], userId) {
  if (!userId || !Array.isArray(queue)) return [];
  return queue.filter((item) => item && item.userId === userId);
}

export function loadQueue(storage = (typeof window !== "undefined" ? window.localStorage : null)) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveQueue(storage = (typeof window !== "undefined" ? window.localStorage : null), queue = []) {
  if (!storage) return;
  try {
    storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch (e) {
    console.warn("Failed to persist event queue to storage:", e);
  }
}

export function clearQueue(storage = (typeof window !== "undefined" ? window.localStorage : null)) {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === "function") {
      storage.removeItem(QUEUE_STORAGE_KEY);
    } else {
      storage.setItem(QUEUE_STORAGE_KEY, "[]");
    }
  } catch (e) {
    console.warn("Failed to clear event queue from storage:", e);
  }
}

export async function flushUserQueue({
  userId,
  storage = (typeof window !== "undefined" ? window.localStorage : null),
  sendRequest,
}) {
  if (!userId || typeof sendRequest !== "function") {
    return { flushed: 0, remaining: loadQueue(storage).length };
  }

  const currentQ = loadQueue(storage);
  const matching = filterQueueByUser(currentQ, userId);
  if (!matching.length) {
    return { flushed: 0, remaining: currentQ.length };
  }

  let remainingQ = [...currentQ];
  let flushed = 0;

  for (const item of matching) {
    try {
      await sendRequest(item);
      remainingQ = removeFromQueue(remainingQ, item.id);
      saveQueue(storage, remainingQ);
      flushed++;
    } catch {
      // Network might still be down, stop flushing and try next time
      break;
    }
  }

  return { flushed, remaining: remainingQ.length };
}
