/**
 * Share one load and retain its result, including errors, until a retry.
 * Create one instance per owner; no work starts until load() is called.
 */
export function createSharedLoad<T>(loader: () => Promise<T>) {
  let promise: Promise<T> | null = null;
  let failed = false;
  let connectionGeneration = 0;
  let loadGeneration = 0;

  return {
    load(): Promise<T> {
      if (!promise) {
        loadGeneration = connectionGeneration;
        promise = Promise.resolve().then(loader).catch((error: unknown) => {
          failed = true;
          throw error;
        });
      }
      return promise;
    },
    resetError(): void {
      if (failed) {
        promise = null;
        failed = false;
      }
    },
    reconnected(): void {
      connectionGeneration++;
    },
    // A reconnect may precede the failure of a still-pending load.
    resetErrorAfterReconnect(): boolean {
      if (!failed || loadGeneration === connectionGeneration) return false;
      promise = null;
      failed = false;
      return true;
    },
  };
}
