import { describe, it, expect, vi, afterEach } from "vitest";
import { BlockLoader } from "../lib/utils/blocks.js";
import { FakeAdapter } from "./fake-adapter.js";

const ROWS = Array.from({ length: 250 }, (_, i) => ({ id: i + 1, n: i % 3 }));

function setup(manualLive = false) {
  vi.useFakeTimers();
  const adapter = new FakeAdapter({ rows: ROWS, manualLive });
  const onChange = vi.fn();
  const onData = vi.fn();
  const loader = new BlockLoader(adapter, {
    blockSize: 100,
    settleMs: 100,
    onChange,
    onData,
  });
  return { adapter, loader, onChange, onData };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("BlockLoader", () => {
  it("creates the initial blocks at once, each a bounded page", async () => {
    const { adapter, loader } = setup();
    const swapped = vi.fn();
    loader.reset({ filters: [] }, [0, 1], swapped);
    expect(adapter.live().map((h) => h.descriptor)).toEqual([
      { filters: [], page: 0, pageSize: 100 },
      { filters: [], page: 1, pageSize: 100 },
    ]);
    for (const h of adapter.live()) (h as { resolve(): void }).resolve();
    expect(swapped).toHaveBeenCalledOnce();
    expect(loader.row(0)).toEqual({ id: 1, n: 0 });
    expect(loader.row(149)).toEqual({ id: 150, n: 2 });
    expect(loader.row(200)).toBeUndefined();
  });

  it("creates newly wanted blocks only once the wanted set settles", () => {
    const { adapter, loader } = setup();
    loader.reset({}, [0], () => {});
    adapter.live()[0].resolve();
    // Dragging: the wanted set changes every few ms
    loader.want([1]);
    vi.advanceTimersByTime(50);
    loader.want([2]);
    vi.advanceTimersByTime(50);
    loader.want([2]); // same set: doesn't restart the wait
    expect(adapter.handles).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(
      adapter.live().map((h) => (h.descriptor as { page: number }).page),
    ).toEqual([2]);
    expect(adapter.handles).toHaveLength(2); // block 1 was never created
  });

  it("drops unwanted blocks at once but keeps pinned ones", () => {
    const { adapter, loader } = setup();
    loader.reset({}, [0, 1], () => {});
    for (const h of adapter.live()) h.resolve();
    loader.want([2], [0]);
    expect(loader.loaded).toEqual([0]);
    vi.advanceTimersByTime(100);
    expect(loader.loaded).toEqual([0, 2]);
    loader.want([2]);
    expect(loader.loaded).toEqual([2]);
    expect(adapter.live()).toHaveLength(1);
  });

  it("keeps serving the old generation until the new one delivers", () => {
    const { adapter, loader } = setup(true);
    loader.reset({}, [0], () => {});
    adapter.live()[0].resolve();
    const swapped = vi.fn();
    loader.reset({ globalSearch: "x" }, [0], swapped);
    expect(loader.row(0)).toEqual({ id: 1, n: 0 }); // old rows still on offer
    expect(adapter.live()).toHaveLength(2);
    adapter.last()!.resolve([{ id: 99 }]);
    expect(swapped).toHaveBeenCalledOnce();
    expect(loader.row(0)).toEqual({ id: 99 });
    expect(adapter.live()).toHaveLength(1);
  });

  it("a superseded generation that never delivered is destroyed", () => {
    const { adapter, loader } = setup(true);
    loader.reset({}, [0], () => {});
    const first = adapter.last()!;
    loader.reset({ globalSearch: "a" }, [0], () => {});
    loader.reset({ globalSearch: "ab" }, [0], () => {});
    expect(first.destroyed).toBe(true);
    expect(adapter.live()).toHaveLength(1);
  });

  it("reports later emissions as data changes, debounced", () => {
    const { adapter, loader, onData } = setup();
    loader.reset({}, [0, 1], () => {});
    for (const h of adapter.live()) h.resolve();
    expect(onData).not.toHaveBeenCalled();
    for (const h of adapter.live()) h.rerun();
    vi.advanceTimersByTime(30);
    expect(onData).toHaveBeenCalledOnce();
  });

  it("finds a row's index by id among loaded blocks", () => {
    const { adapter, loader } = setup();
    loader.reset({}, [0, 1], () => {});
    for (const h of adapter.live()) h.resolve();
    expect(loader.indexOf("id", "150")).toBe(149);
    expect(loader.indexOf("id", "250")).toBe(-1);
  });

  it("an error in a block is reported, and destroy leaks nothing", () => {
    const { adapter, loader } = setup();
    loader.reset({}, [0], () => {});
    adapter.live()[0].fail("boom");
    expect(loader.error?.message).toBe("boom");
    loader.want([1]);
    vi.advanceTimersByTime(100);
    loader.destroy();
    expect(adapter.live()).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(adapter.handles.every((h) => h.destroyed)).toBe(true);
  });
});
