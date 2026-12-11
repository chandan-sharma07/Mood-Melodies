import { describe, it, expect } from "vitest";
import {
  computeEndedBy,
  addToQueue,
  removeFromQueue,
  filterQueueByUser,
  loadQueue,
  saveQueue,
  clearQueue,
  flushUserQueue,
  QUEUE_STORAGE_KEY,
} from "./eventQueue.js";

function makeMemoryStorage() {
  const store = {};
  return {
    store,
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, val) => {
      store[key] = val;
    },
    removeItem: (key) => {
      delete store[key];
    },
  };
}

describe("eventQueue - computeEndedBy", () => {
  it("returns completed if natural completion", () => {
    expect(computeEndedBy("completed", 120)).toBe("completed");
    expect(computeEndedBy("completed", 5)).toBe("completed");
  });

  it("returns closed on page closed/hide", () => {
    expect(computeEndedBy("closed", 15)).toBe("closed");
    expect(computeEndedBy("closed", 60)).toBe("closed");
  });

  it("marks next/previous before 30s as skipped", () => {
    expect(computeEndedBy("next", 0)).toBe("skipped");
    expect(computeEndedBy("next", 29)).toBe("skipped");
    expect(computeEndedBy("prev", 10)).toBe("skipped");
  });

  it("marks next/previous at or after 30s as switched", () => {
    expect(computeEndedBy("next", 30)).toBe("switched");
    expect(computeEndedBy("next", 45)).toBe("switched");
    expect(computeEndedBy("prev", 60)).toBe("switched");
  });
});

describe("eventQueue - User-scoped Queue Helpers", () => {
  it("stores userId on every queued item and ignores items without userId", () => {
    const q0 = addToQueue([], { url: "/api/events/mood", data: { mood: "happy" } });
    expect(q0.length).toBe(0);

    const q1 = addToQueue([], { userId: "u1", url: "/api/events/mood", data: { mood: "happy" } });
    expect(q1.length).toBe(1);
    expect(q1[0].userId).toBe("u1");
    expect(q1[0].data.mood).toBe("happy");
    expect(q1[0].id).toBeDefined();

    const q2 = addToQueue(q1, { userId: "u2", url: "/api/events/play", data: { trackId: "t1" } });
    expect(q2.length).toBe(2);
    expect(filterQueueByUser(q2, "u1").map((i) => i.id)).toEqual([q1[0].id]);

    const q3 = removeFromQueue(q2, q1[0].id);
    expect(q3.length).toBe(1);
    expect(q3[0].userId).toBe("u2");
  });

  it("loads, saves, and clears storage cleanly", () => {
    const storage = makeMemoryStorage();

    expect(loadQueue(storage)).toEqual([]);
    saveQueue(storage, [{ id: "1", userId: "u1", test: true }]);
    expect(JSON.parse(storage.store[QUEUE_STORAGE_KEY])).toEqual([
      { id: "1", userId: "u1", test: true },
    ]);
    expect(loadQueue(storage)).toEqual([{ id: "1", userId: "u1", test: true }]);

    clearQueue(storage);
    expect(loadQueue(storage)).toEqual([]);
    expect(storage.store[QUEUE_STORAGE_KEY]).toBeUndefined();
  });

  it("flushes only items matching the current userId and leaves others untouched", async () => {
    const storage = makeMemoryStorage();
    saveQueue(storage, [
      { id: "a", userId: "user-1", url: "/api/events/mood", method: "post", data: { mood: "happy" } },
      { id: "b", userId: "user-2", url: "/api/events/mood", method: "post", data: { mood: "sad" } },
      { id: "legacy", url: "/api/events/mood", method: "post", data: { mood: "chill" } },
      { id: "c", userId: "user-1", url: "/api/events/play", method: "post", data: { trackId: "t1" } },
    ]);

    const sent = [];
    const result = await flushUserQueue({
      userId: "user-1",
      storage,
      sendRequest: async (item) => {
        sent.push(item.id);
      },
    });

    assertQueueResult(result, sent, storage);
  });
});

function assertQueueResult(result, sent, storage) {
  expect(result).toEqual({ flushed: 2, remaining: 2 });
  expect(sent).toEqual(["a", "c"]);
  expect(loadQueue(storage).map((i) => i.id)).toEqual(["b", "legacy"]);
}
