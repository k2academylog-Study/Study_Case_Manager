import { AsyncLocalStorage } from "node:async_hooks";

export type CloseablePool = {
  end: () => Promise<void>;
  __closing?: boolean;
};

export type RequestPgStore = {
  pools: Map<string, CloseablePool>;
};

const SCOPE_SYMBOL = Symbol.for("k2.websitePgRequestScope");

function getAls(): AsyncLocalStorage<RequestPgStore> {
  const globalRegistry = globalThis as Record<symbol, unknown>;
  if (!globalRegistry[SCOPE_SYMBOL]) {
    globalRegistry[SCOPE_SYMBOL] = new AsyncLocalStorage<RequestPgStore>();
  }
  return globalRegistry[SCOPE_SYMBOL] as AsyncLocalStorage<RequestPgStore>;
}

export function isCloudflareWorkersRuntime(): boolean {
  if (typeof navigator === "object" && navigator !== null && navigator.userAgent === "Cloudflare-Workers") {
    return true;
  }
  return typeof (globalThis as { WebSocketPair?: unknown }).WebSocketPair !== "undefined";
}

export function getRequestPgStore(): RequestPgStore | undefined {
  return getAls().getStore();
}

export function runWithRequestPgScope<T>(fn: () => Promise<T>): { store: RequestPgStore; promise: Promise<T> } {
  const store: RequestPgStore = { pools: new Map() };
  return {
    store,
    promise: getAls().run(store, fn),
  };
}

export async function closeRequestPgStore(store: RequestPgStore): Promise<void> {
  if (store.pools.size === 0) return;
  const pools = [...store.pools.values()];
  store.pools.clear();
  await Promise.allSettled(
    pools.map(async pool => {
      pool.__closing = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          pool.end(),
          new Promise<void>(resolve => {
            timer = setTimeout(resolve, 1500);
          }),
        ]);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn("[website-db] Request pool cleanup warning:", message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_URL]"));
      } finally {
        if (timer) clearTimeout(timer);
      }
    })
  );
}
