/**
 * Code or data kept out of the boot bundle: fetched once, on first need, and read without waiting from then on.
 * A failed fetch is not remembered, so the next call tries again.
 */
export class Lazy<T> {
  private value: T | undefined;
  private pending: Promise<T> | null = null;
  private readonly fetch: () => Promise<T>;

  constructor(fetch: () => Promise<T>) {
    this.fetch = fetch;
  }

  /** What was fetched, undefined until then. */
  get now(): T | undefined {
    return this.value;
  }

  load(): Promise<T> {
    this.pending ??= this.fetch().then(
      (v) => (this.value = v),
      (err: unknown) => {
        this.pending = null;
        throw err;
      },
    );
    return this.pending;
  }
}
