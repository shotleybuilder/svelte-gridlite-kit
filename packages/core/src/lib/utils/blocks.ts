/**
 * blocks.ts — the live queries behind infinite scroll (#64).
 *
 * The result is cut into fixed blocks; block k is an ordinary paged live query
 * (`page: k, pageSize: blockSize`), so any QueryAdapter supports it. Only the
 * blocks the grid wants (around the viewport) and the pinned ones (holding the
 * focused or open row) stay live; the rest are destroyed at once.
 *
 * - New blocks are created only once the wanted set has stopped changing for
 *   `settleMs`, so dragging the scrollbar doesn't queue a query per frame.
 * - `reset()` starts a new generation (new filters or sort) but keeps serving
 *   the old blocks until the new generation's first blocks arrive (#44).
 *
 * Plain TypeScript with callbacks: GridLite bumps a version on `onChange`.
 */
import type {
  LiveQueryHandle,
  LiveQueryState,
  QueryAdapter,
  QueryDescriptor,
} from "../adapter.js";

type Row = Record<string, unknown>;

interface Block {
  handle: LiveQueryHandle;
  rows: Row[] | null;
  error: Error | null;
  unsubscribe: () => void;
}

export interface BlockLoaderOptions {
  blockSize: number;
  settleMs: number;
  /** The rows on offer changed (a block arrived, or was dropped). */
  onChange: () => void;
  /** A block re-emitted: the data changed, so totals may have. Debounced. */
  onData: () => void;
}

export class BlockLoader {
  private blocks = new Map<number, Block>();
  /** The next generation's blocks, until they've all delivered once. */
  private pending: Map<number, Block> | null = null;
  private pendingSwap: (() => void) | null = null;
  private descriptor: QueryDescriptor | null = null;
  private wanted: number[] = [];
  private pinned: number[] = [];
  private wantedKey = "";
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private dataTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  constructor(
    private adapter: QueryAdapter,
    private opts: BlockLoaderOptions,
  ) {}

  /**
   * Start a new generation: create `initial` blocks now. The old blocks stay
   * on offer until every initial block has delivered, then `onSwap` runs and
   * the old ones are destroyed.
   */
  reset(
    descriptor: QueryDescriptor,
    initial: number[],
    onSwap: () => void,
  ): void {
    clearTimeout(this.settleTimer);
    if (this.pending) this.dropAll(this.pending);
    this.descriptor = descriptor;
    this.pending = new Map();
    this.pendingSwap = onSwap;
    this.wanted = initial;
    this.pinned = [];
    this.wantedKey = initial.join(",");
    const pending = this.pending;
    for (const k of initial) this.create(k, pending);
    if (initial.length === 0) this.swap();
  }

  /**
   * The blocks to keep: `wanted` are created (after the settle delay),
   * `pinned` are only kept if already loaded. Everything else is destroyed.
   */
  want(wanted: number[], pinned: number[] = []): void {
    if (this.destroyed || this.pending) {
      // Recorded; applied when the new generation takes over
      this.wanted = wanted;
      this.pinned = pinned;
      return;
    }
    this.wanted = wanted;
    this.pinned = pinned;
    const keep = new Set([...wanted, ...pinned]);
    let dropped = false;
    for (const [k, block] of this.blocks) {
      if (keep.has(k)) continue;
      this.drop(block);
      this.blocks.delete(k);
      dropped = true;
    }
    if (dropped) this.opts.onChange();

    const key = wanted.join(",");
    const missing = wanted.some((k) => !this.blocks.has(k));
    if (!missing) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
      this.wantedKey = key;
      return;
    }
    // Restart the wait only when the wanted set changes
    if (key === this.wantedKey && this.settleTimer !== undefined) return;
    this.wantedKey = key;
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = undefined;
      this.createMissing();
    }, this.opts.settleMs);
  }

  /** The row at absolute `index`, if its block has delivered. */
  row(index: number): Row | undefined {
    const k = Math.floor(index / this.opts.blockSize);
    return this.blocks.get(k)?.rows?.[index - k * this.opts.blockSize];
  }

  /** The absolute index of the row whose `field` stringifies to `id`, among loaded blocks. */
  indexOf(field: string, id: string): number {
    for (const [k, block] of this.blocks) {
      const i = block.rows?.findIndex((r) => String(r[field]) === id) ?? -1;
      if (i >= 0) return k * this.opts.blockSize + i;
    }
    return -1;
  }

  /** The first error any current block reported. */
  get error(): Error | null {
    for (const block of this.blocks.values())
      if (block.error) return block.error;
    return null;
  }

  /** Loaded block indexes, for tests. */
  get loaded(): number[] {
    return [...this.blocks.keys()].sort((a, b) => a - b);
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.settleTimer);
    clearTimeout(this.dataTimer);
    this.dropAll(this.blocks);
    if (this.pending) this.dropAll(this.pending);
    this.pending = null;
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private createMissing() {
    if (this.destroyed || this.pending || !this.descriptor) return;
    let created = false;
    for (const k of this.wanted) {
      if (this.blocks.has(k)) continue;
      this.create(k, this.blocks);
      created = true;
    }
    if (created) this.opts.onChange();
  }

  /** Create block `k` in `owner` (registered before subscribing: a handle may deliver at once). */
  private create(k: number, owner: Map<number, Block>): void {
    const handle = this.adapter.createLiveQuery({
      ...this.descriptor!,
      page: k,
      pageSize: this.opts.blockSize,
    });
    const block: Block = {
      handle,
      rows: null,
      error: null,
      unsubscribe: () => {},
    };
    owner.set(k, block);
    let delivered = false;
    block.unsubscribe = handle.subscribe((state: LiveQueryState) => {
      // A dropped block's handle can still emit before destroy completes
      if (owner.get(k) !== block || state.loading) return;
      block.rows = state.error ? [] : state.rows;
      block.error = state.error;
      if (owner === this.pending) {
        delivered = true;
        if ([...owner.values()].every((b) => b.rows !== null)) this.swap();
        return;
      }
      this.opts.onChange();
      if (delivered && !state.error) this.dataChanged();
      delivered = true;
    });
  }

  private swap() {
    const next = this.pending!;
    const onSwap = this.pendingSwap;
    this.pending = null;
    this.pendingSwap = null;
    this.dropAll(this.blocks);
    this.blocks = next;
    onSwap?.();
    this.opts.onChange();
    // Apply what was asked for while the new generation loaded
    this.wantedKey = "";
    this.want(this.wanted, this.pinned);
  }

  private dataChanged() {
    clearTimeout(this.dataTimer);
    this.dataTimer = setTimeout(() => {
      if (!this.destroyed) this.opts.onData();
    }, 30);
  }

  private drop(block: Block) {
    block.unsubscribe();
    void block.handle.destroy();
  }

  private dropAll(map: Map<number, Block>) {
    const blocks = [...map.values()];
    map.clear();
    for (const b of blocks) this.drop(b);
  }
}
