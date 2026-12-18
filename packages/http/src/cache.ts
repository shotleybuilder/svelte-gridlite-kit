/**
 * Request cache for the HTTP adapter: a small LRU of parsed bodies keyed by
 * URL, and in-flight dedupe so equal requests share one fetch.
 *
 * Reference data doesn't change while a page is open, so a cached body is
 * served until it is evicted or a `fresh` request (refresh) replaces it.
 */
export class RequestCache {
  private entries = new Map<string, unknown>();
  private inflight = new Map<string, Promise<unknown>>();

  /** `size` 0 turns the LRU off; dedupe still applies. */
  constructor(private readonly size: number) {}

  get<T>(url: string, load: () => Promise<T>, fresh = false): Promise<T> {
    if (!fresh && this.entries.has(url)) {
      const body = this.entries.get(url) as T;
      // Re-insert so the entry becomes the most recently used.
      this.entries.delete(url);
      this.entries.set(url, body);
      return Promise.resolve(body);
    }
    const pending = this.inflight.get(url);
    if (pending && !fresh) return pending as Promise<T>;

    const p = load().then((body) => {
      this.remember(url, body);
      return body;
    });
    this.inflight.set(url, p);
    const clear = () => {
      if (this.inflight.get(url) === p) this.inflight.delete(url);
    };
    p.then(clear, clear);
    return p;
  }

  clear(): void {
    this.entries.clear();
    this.inflight.clear();
  }

  private remember(url: string, body: unknown): void {
    if (this.size <= 0) return;
    this.entries.delete(url);
    this.entries.set(url, body);
    while (this.entries.size > this.size) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }
}
