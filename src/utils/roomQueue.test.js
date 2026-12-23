import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MEMBER_QUEUE_LIMIT,
  MAX_MEMBER_QUEUE_LIMIT,
  getRoomQueueItems
} from "./roomQueue.js";

test("exports expected queue limit constants", () => {
  assert.equal(DEFAULT_MEMBER_QUEUE_LIMIT, 1);
  assert.equal(MAX_MEMBER_QUEUE_LIMIT, 20);
});

test("returns an empty array for missing or empty room queue data", () => {
  assert.deepEqual(getRoomQueueItems(null), []);
  assert.deepEqual(getRoomQueueItems(undefined), []);
  assert.deepEqual(getRoomQueueItems({}), []);
  assert.deepEqual(getRoomQueueItems({ queue: {}, memberQueue: {} }), []);
});

test("merges legacy queue and memberQueue items sorted by order", () => {
  const room = {
    queue: {
      q1: { videoId: "vid-legacy-1", title: "Legacy Song", order: 2 }
    },
    memberQueue: {
      userA: {
        m1: { videoId: "vid-a-1", title: "Member A Song", order: 1 }
      },
      userB: {
        m2: { videoId: "vid-b-1", title: "Member B Song", order: 3 }
      }
    }
  };

  const items = getRoomQueueItems(room);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((item) => item.id), [
    "member:userA:m1",
    "legacy:q1",
    "member:userB:m2"
  ]);
  assert.equal(items[0].dbPath, "memberQueue/userA/m1");
  assert.equal(items[0].queueOwnerUid, "userA");
  assert.equal(items[0].queueSource, "memberQueue");
  assert.equal(items[1].dbPath, "queue/q1");
  assert.equal(items[1].queueOwnerUid, "__legacy__");
  assert.equal(items[1].queueSource, "queue");
});

test("filters out entries missing videoId and handles missing order", () => {
  const room = {
    queue: {
      invalid: { title: "No Video" },
      unordered: { videoId: "vid-0", title: "Unordered" }
    },
    memberQueue: {
      userA: {
        invalid: null,
        ordered: { videoId: "vid-1", title: "Ordered", order: 5 }
      }
    }
  };

  const items = getRoomQueueItems(room);
  assert.deepEqual(items.map((item) => item.videoId), ["vid-0", "vid-1"]);
});
