import { test } from "node:test";
import assert from "node:assert/strict";
import { createSharedLoad } from "../src/lib/shared-load.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("a delayed load is shared across repeated requests and survives a detached subscriber", async () => {
  const pending = deferred<object>();
  const result = {};
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    return pending.promise;
  });

  const first = shared.load();
  let cancelled = false;
  let detachedResult: object | undefined;
  const detached = first.then((value) => {
    if (!cancelled) detachedResult = value;
  });
  cancelled = true;
  const remounted = shared.load();
  assert.strictEqual(remounted, first);
  await Promise.resolve();
  assert.equal(calls, 1);
  shared.resetError();
  assert.strictEqual(shared.load(), first);

  pending.resolve(result);
  assert.strictEqual(await remounted, result);
  await detached;
  assert.equal(detachedResult, undefined);
  assert.strictEqual(await shared.load(), result);
  assert.equal(calls, 1);
});

test("failure remains observable after leaving; explicit retry starts one fresh load", async () => {
  const initial = deferred<string>();
  const retry = deferred<string>();
  const error = new Error("offline");
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    return calls === 1 ? initial.promise : retry.promise;
  });

  const first = shared.load();
  const observedFailure = assert.rejects(first, (reason) => reason === error);
  await Promise.resolve();
  initial.reject(error);
  await observedFailure;
  assert.strictEqual(shared.load(), first);
  await assert.rejects(shared.load(), (reason) => reason === error);
  assert.equal(calls, 1);

  shared.resetError();
  const retried = shared.load();
  assert.notStrictEqual(retried, first);
  assert.strictEqual(shared.load(), retried);
  await Promise.resolve();
  assert.equal(calls, 2);
  retry.resolve("loaded");
  assert.equal(await retried, "loaded");
  shared.resetError();
  assert.equal(await shared.load(), "loaded");
  assert.equal(calls, 2);
});

test("synchronous loader errors remain retryable", async () => {
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    if (calls === 1) throw new Error("failed");
    return Promise.resolve("loaded");
  });
  await assert.rejects(shared.load(), /failed/);
  await assert.rejects(shared.load(), /failed/);
  assert.equal(calls, 1);
  shared.resetError();
  assert.equal(await shared.load(), "loaded");
  assert.equal(calls, 2);
});

test("reconnection makes a failed load retryable without starting work until needed", async () => {
  let calls = 0;
  const shared = createSharedLoad(async () => {
    calls++;
    if (calls === 1) throw new Error("offline");
    return "loaded";
  });
  await assert.rejects(shared.load(), /offline/);
  shared.reconnected();
  assert.equal(calls, 1);
  assert.equal(shared.resetErrorAfterReconnect(), true);
  const retry = shared.load();
  assert.strictEqual(shared.load(), retry);
  assert.equal(await retry, "loaded");
  assert.equal(calls, 2);
  shared.reconnected();
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.strictEqual(shared.load(), retry);
});

test("a reconnect during an in-flight load retries only if that load subsequently fails", async () => {
  const pending = deferred<string>();
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    return calls === 1 ? pending.promise : Promise.resolve("loaded");
  });
  const first = shared.load();
  const failure = assert.rejects(first, /offline/);
  await Promise.resolve();
  shared.reconnected();
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.strictEqual(shared.load(), first);
  pending.reject(new Error("offline"));
  await failure;
  assert.equal(shared.resetErrorAfterReconnect(), true);
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.equal(await shared.load(), "loaded");
  assert.equal(calls, 2);
});

test("manual retry and reconnect do not replace an in-flight or successful load", async () => {
  const pending = deferred<string>();
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    return pending.promise;
  });
  const first = shared.load();
  await Promise.resolve();
  shared.reconnected();
  shared.resetError();
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.strictEqual(shared.load(), first);
  pending.resolve("loaded");
  assert.equal(await first, "loaded");
  shared.resetError();
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.strictEqual(shared.load(), first);
  assert.equal(calls, 1);
});

test("a failure from a retry started after reconnect requires another reconnect or manual retry", async () => {
  let calls = 0;
  const shared = createSharedLoad(async () => {
    calls++;
    throw new Error("unavailable");
  });
  await assert.rejects(shared.load(), /unavailable/);
  shared.reconnected();
  assert.equal(shared.resetErrorAfterReconnect(), true);
  await assert.rejects(shared.load(), /unavailable/);
  assert.equal(shared.resetErrorAfterReconnect(), false);
  assert.equal(calls, 2);
  shared.resetError();
  await assert.rejects(shared.load(), /unavailable/);
  assert.equal(calls, 3);
});

test("a detached subscriber does not retry a late failure; a later subscriber can", async () => {
  const pending = deferred<string>();
  let calls = 0;
  const shared = createSharedLoad(() => {
    calls++;
    return calls === 1 ? pending.promise : Promise.resolve("loaded");
  });
  let cancelled = false;
  let notified = false;
  const subscriber = shared.load().catch(() => {
    if (cancelled) return;
    notified = true;
    if (shared.resetErrorAfterReconnect()) void shared.load();
  });
  await Promise.resolve();
  cancelled = true;
  shared.reconnected();
  pending.reject(new Error("offline"));
  await subscriber;
  assert.equal(notified, false);
  assert.equal(calls, 1);
  assert.equal(shared.resetErrorAfterReconnect(), true);
  assert.equal(await shared.load(), "loaded");
  assert.equal(calls, 2);
});
