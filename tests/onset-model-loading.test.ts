import { test } from "node:test";
import assert from "node:assert/strict";
import { createSharedLoad } from "../src/lib/shared-load.ts";
import { ONSET_FEATURE_COLUMNS, ONSET_HORIZONS, ONSET_MODEL_NAMES } from "../src/lib/substorm-onset-features.ts";
import { loadSubstormOnsetModels } from "../src/lib/substorm-onset-models.ts";
import { loadOnsetModels } from "../src/lib/substorm-onset.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const manifest = JSON.stringify({
  feature_columns: ONSET_FEATURE_COLUMNS,
  horizons_minutes: ONSET_HORIZONS,
  model_names: ONSET_MODEL_NAMES,
  models: Object.fromEntries(ONSET_MODEL_NAMES.map((model) => [model, {
    horizons: Object.fromEntries(ONSET_HORIZONS.map((horizon) => [String(horizon), {
      model_file: `${model}-${horizon}`,
      thresholds: {},
      calibration: { calibrator: { method: "isotonic_linear", scores: [0, 1], fitted: [0, 1] } },
    }])),
  }])),
});
const lightgbm = `feature_names=${ONSET_FEATURE_COLUMNS.join(" ")}
Tree=0
num_leaves=2
split_feature=0
threshold=0
decision_type=0
left_child=-1
right_child=-2
leaf_value=0 0
`;
const xgboost = JSON.stringify({ learner: {
  feature_names: ONSET_FEATURE_COLUMNS,
  learner_model_param: { base_score: "0.5" },
  gradient_booster: { name: "gbtree", model: { trees: [{
    left_children: [-1], right_children: [-1], split_indices: [0], split_conditions: [0], default_left: [0],
  }] } },
} });
const textFor = (name: string) => name === "live_models.json" ? manifest : name.startsWith("lightgbm") ? lightgbm : xgboost;
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const baseUrl = "https://synthetic.invalid/models/";

test("reconnect retry shares the real loader and waits for an aborted response body", async () => {
  const failure = deferred<Response>();
  const body = deferred<string>();
  const bodyStarted = deferred<void>();
  const counts = new Map<string, number>();
  let oldSignal: AbortSignal | undefined;
  const mockFetch: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.split("/").pop()!;
    const count = (counts.get(name) ?? 0) + 1;
    counts.set(name, count);
    if (name === "lightgbm-15" && count === 1) return failure.promise;
    if (name === "lightgbm-30" && count === 1) {
      oldSignal = init?.signal as AbortSignal;
      bodyStarted.resolve();
      return { ok: true, text: () => body.promise } as Response;
    }
    return new Response(textFor(name));
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    const shared = createSharedLoad(() => loadOnsetModels(baseUrl));
    const first = shared.load();
    const rejected = assert.rejects(first, /synthetic failure/);
    await bodyStarted.promise;
    shared.reconnected();
    shared.resetError();
    assert.strictEqual(shared.load(), first);
    failure.reject(new Error("synthetic failure"));
    await rejected;
    assert.equal(oldSignal?.aborted, true);
    assert.equal(shared.resetErrorAfterReconnect(), true);
    const retry = shared.load();
    assert.strictEqual(shared.load(), retry);
    await tick();
    assert.equal(counts.get("lightgbm-30"), 1);
    body.resolve(lightgbm);
    const result = await retry;
    assert.equal(counts.get("lightgbm-30"), 2);
    shared.resetError();
    shared.reconnected();
    assert.equal(shared.resetErrorAfterReconnect(), false);
    assert.strictEqual(await shared.load(), result);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("timeout stays visible and manual retries never overlap a non-abortable manifest", async () => {
  const hung = deferred<Response>();
  let calls = 0;
  let firstSignal: AbortSignal | undefined;
  const mockFetch: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.split("/").pop()!;
    if (name === "live_models.json") {
      calls++;
      if (calls === 1) {
        firstSignal = init?.signal as AbortSignal;
        return hung.promise;
      }
    }
    return new Response(textFor(name));
  };
  const shared = createSharedLoad(() => loadSubstormOnsetModels(baseUrl, mockFetch, 40));
  await assert.rejects(shared.load(), /Zeitüberschreitung/);
  assert.equal(firstSignal?.aborted, true);
  await assert.rejects(shared.load(), /Zeitüberschreitung/);
  assert.equal(calls, 1);
  shared.resetError();
  await assert.rejects(shared.load(), /Zeitüberschreitung/);
  assert.equal(calls, 1);
  hung.resolve(new Response(manifest));
  await tick();
  shared.resetError();
  assert.ok(await shared.load());
  assert.equal(calls, 2);
});

test("a timeout aborts parallel boosters and a cooperative transport can retry", async () => {
  let boosterCalls = 0;
  let aborted = 0;
  let hanging = true;
  const mockFetch: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.split("/").pop()!;
    if (name === "live_models.json") return new Response(manifest);
    boosterCalls++;
    if (!hanging) return new Response(textFor(name));
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        aborted++;
        reject(init.signal?.reason);
      }, { once: true });
    });
  };
  await assert.rejects(loadSubstormOnsetModels(baseUrl, mockFetch, 40), /Zeitüberschreitung/);
  assert.equal(boosterCalls, 6);
  assert.equal(aborted, 6);
  hanging = false;
  assert.ok(await loadSubstormOnsetModels(baseUrl, mockFetch, 200));
  assert.equal(boosterCalls, 12);
});

test("concurrent independent loads serialize each URL, including response bodies", async () => {
  const active = new Map<string, number>();
  const max = new Map<string, number>();
  const mockFetch: typeof fetch = async (input) => {
    const name = new URL(String(input)).pathname.split("/").pop()!;
    active.set(name, (active.get(name) ?? 0) + 1);
    max.set(name, Math.max(max.get(name) ?? 0, active.get(name)!));
    return {
      ok: true,
      text: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        active.set(name, active.get(name)! - 1);
        return textFor(name);
      },
    } as Response;
  };
  const [first, second] = await Promise.all([
    loadSubstormOnsetModels(baseUrl, mockFetch, 1000),
    loadSubstormOnsetModels(baseUrl, mockFetch, 1000),
  ]);
  assert.ok(first && second);
  assert.equal(max.size, 7);
  assert.deepEqual([...max.values()], Array(7).fill(1));
});
