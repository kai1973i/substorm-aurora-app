/** Serialize live requests and discard results started before a connection loss. */
export function createLiveRefreshCoordinator<T>(
  load: () => Promise<T>,
  handlers: {
    start: () => void;
    success: (value: T) => void;
    failure: (error: unknown) => void;
    settled: () => void;
  },
  initiallyOnline: boolean,
) {
  let online = initiallyOnline;
  let generation = 0;
  let running = false;
  let pending = false;
  let stopped = false;

  const request = () => {
    if (stopped || !online) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    const started = generation;
    handlers.start();
    void Promise.resolve()
      .then(load)
      .then(
        (value) => {
          if (!stopped && online && generation === started) handlers.success(value);
        },
        (error: unknown) => {
          if (!stopped && online && generation === started) handlers.failure(error);
        },
      )
      .finally(() => {
        running = false;
        if (stopped) return;
        handlers.settled();
        if (pending && online) {
          pending = false;
          request();
        }
      });
  };

  return {
    request,
    offline() {
      online = false;
      generation++;
      pending = false;
    },
    online() {
      online = true;
      request();
    },
    stop() {
      stopped = true;
      pending = false;
    },
  };
}
