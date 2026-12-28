import test from "node:test";
import assert from "node:assert/strict";
import { createLiveRefreshCoordinator } from "../src/lib/live-refresh-coordinator.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

test("reconnection queues one fresh request and discards pre-offline success", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const calls: string[] = [];
  let count = 0;
  const coordinator = createLiveRefreshCoordinator(
    () => (++count === 1 ? first.promise : second.promise),
    {
      start: () => calls.push("start"),
      success: (value) => calls.push(value),
      failure: () => calls.push("failure"),
      settled: () => calls.push("settled"),
    },
    true,
  );
  coordinator.request();
  await flush();
  coordinator.offline();
  coordinator.request();
  coordinator.online();
  coordinator.request();
  first.resolve("old");
  await flush();
  assert.equal(count, 2);
  assert.deepEqual(calls, ["start", "settled", "start"]);
  second.resolve("new");
  await flush();
  assert.deepEqual(calls, ["start", "settled", "start", "new", "settled"]);
});

test("online is not success; failed reconnect can be retried", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const calls: string[] = [];
  let count = 0;
  const coordinator = createLiveRefreshCoordinator(
    () => (++count === 1 ? first.promise : second.promise),
    {
      start: () => calls.push("start"),
      success: (value) => calls.push(value),
      failure: () => calls.push("failure"),
      settled: () => calls.push("settled"),
    },
    false,
  );
  coordinator.request();
  assert.equal(count, 0);
  coordinator.online();
  await flush();
  assert.deepEqual(calls, ["start"]);
  first.reject(new Error("unreachable"));
  await flush();
  assert.deepEqual(calls, ["start", "failure", "settled"]);
  coordinator.request();
  await flush();
  second.resolve("new");
  await flush();
  assert.deepEqual(calls, ["start", "failure", "settled", "start", "new", "settled"]);
});

test("stopped coordinator ignores late results", async () => {
  const pending = deferred<string>();
  const calls: string[] = [];
  const coordinator = createLiveRefreshCoordinator(() => pending.promise, {
    start: () => calls.push("start"),
    success: () => calls.push("success"),
    failure: () => calls.push("failure"),
    settled: () => calls.push("settled"),
  }, true);
  coordinator.request();
  await flush();
  coordinator.stop();
  pending.resolve("late");
  await flush();
  assert.deepEqual(calls, ["start"]);
});
