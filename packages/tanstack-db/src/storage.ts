import type { ColumnStateEntry } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ViewPreset } from "@shotleybuilder/svelte-gridlite-kit/types";

/**
 * StorageProvider — pluggable persistence for view/column state.
 *
 * TanStack DB has no SQL backend, so we abstract state persistence
 * behind this interface. Two built-in implementations:
 *   - InMemoryStorage (default, ephemeral)
 *   - LocalStorageProvider (persists to window.localStorage)
 */
export interface StorageProvider {
  loadColumnState(gridId: string, viewId?: string): Promise<ColumnStateEntry[]>;
  saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void>;
  saveView(gridId: string, view: ViewPreset): Promise<void>;
  /** View ids are scoped to their grid (#57). */
  loadView(gridId: string, viewId: string): Promise<ViewPreset | null>;
  loadViews(gridId: string): Promise<ViewPreset[]>;
  /** Deletes the grid's view, its column state and (if it was) the grid's default. */
  deleteView(gridId: string, viewId: string): Promise<void>;
  loadDefaultView(gridId: string): Promise<ViewPreset | null>;
  setDefaultView(gridId: string, viewId: string): Promise<void>;
}

const byName = (a: ViewPreset, b: ViewPreset) => a.name.localeCompare(b.name);

// ─── InMemoryStorage ──────────────────────────────────────────────────────────

interface GridStore {
  /** Column state; the key is the view id, or "" for the grid's own state. */
  columnState: Map<string, ColumnStateEntry[]>;
  views: Map<string, ViewPreset>;
  defaultView: string | null;
}

export class InMemoryStorage implements StorageProvider {
  private grids = new Map<string, GridStore>();

  private grid(gridId: string): GridStore {
    let g = this.grids.get(gridId);
    if (!g) {
      g = { columnState: new Map(), views: new Map(), defaultView: null };
      this.grids.set(gridId, g);
    }
    return g;
  }

  async loadColumnState(
    gridId: string,
    viewId?: string,
  ): Promise<ColumnStateEntry[]> {
    return this.grids.get(gridId)?.columnState.get(viewId ?? "") ?? [];
  }

  async saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void> {
    this.grid(gridId).columnState.set(viewId ?? "", columns);
  }

  async saveView(gridId: string, view: ViewPreset): Promise<void> {
    this.grid(gridId).views.set(view.id, view);
  }

  async loadView(gridId: string, viewId: string): Promise<ViewPreset | null> {
    return this.grids.get(gridId)?.views.get(viewId) ?? null;
  }

  async loadViews(gridId: string): Promise<ViewPreset[]> {
    return [...(this.grids.get(gridId)?.views.values() ?? [])].sort(byName);
  }

  async deleteView(gridId: string, viewId: string): Promise<void> {
    const g = this.grids.get(gridId);
    if (!g) return;
    g.views.delete(viewId);
    if (viewId !== "") g.columnState.delete(viewId);
    if (g.defaultView === viewId) g.defaultView = null;
  }

  async loadDefaultView(gridId: string): Promise<ViewPreset | null> {
    const g = this.grids.get(gridId);
    return g?.defaultView ? (g.views.get(g.defaultView) ?? null) : null;
  }

  async setDefaultView(gridId: string, viewId: string): Promise<void> {
    this.grid(gridId).defaultView = viewId;
  }
}

// ─── LocalStorageProvider ─────────────────────────────────────────────────────

/**
 * Keys are `<prefix>:<kind>:<part>[:<part>]`, with each part URI-encoded so a
 * `:` in a grid or view id can't make two keys collide (#57). Ids made of
 * letters, digits, `-`, `_` and `.` encode to themselves, so column state
 * saved by 0.10 is still found.
 */
export class LocalStorageProvider implements StorageProvider {
  private prefix: string;

  constructor(prefix = "gridlite") {
    this.prefix = prefix;
  }

  private key(kind: string, ...parts: string[]): string {
    return [this.prefix, kind, ...parts.map(encodeURIComponent)].join(":");
  }

  private colKey(gridId: string, viewId?: string): string {
    return viewId === undefined
      ? this.key("colstate", gridId)
      : this.key("colstate", gridId, viewId);
  }

  private getJSON<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  private setJSON(key: string, value: unknown): void {
    localStorage.setItem(key, JSON.stringify(value));
  }

  /** The grid's view ids; a corrupt index reads as empty instead of throwing (#57). */
  private viewIds(gridId: string): string[] {
    const ids = this.getJSON<unknown>(this.key("viewindex", gridId));
    return Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === "string")
      : [];
  }

  async loadColumnState(
    gridId: string,
    viewId?: string,
  ): Promise<ColumnStateEntry[]> {
    const state = this.getJSON<unknown>(this.colKey(gridId, viewId));
    return Array.isArray(state) ? (state as ColumnStateEntry[]) : [];
  }

  async saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void> {
    this.setJSON(this.colKey(gridId, viewId), columns);
  }

  async saveView(gridId: string, view: ViewPreset): Promise<void> {
    this.setJSON(this.key("view", gridId, view.id), view);
    const ids = this.viewIds(gridId);
    if (!ids.includes(view.id))
      this.setJSON(this.key("viewindex", gridId), [...ids, view.id]);
  }

  async loadView(gridId: string, viewId: string): Promise<ViewPreset | null> {
    const view = this.getJSON<ViewPreset>(this.key("view", gridId, viewId));
    if (view) return view;
    // 0.10 stored views by id alone (`<prefix>:view:<id>`); read those for
    // views this grid's index lists, and move them under the grid.
    if (!this.viewIds(gridId).includes(viewId)) return null;
    const legacy = this.getJSON<ViewPreset>(`${this.prefix}:view:${viewId}`);
    if (legacy) this.setJSON(this.key("view", gridId, viewId), legacy);
    return legacy;
  }

  async loadViews(gridId: string): Promise<ViewPreset[]> {
    const views: ViewPreset[] = [];
    for (const id of this.viewIds(gridId)) {
      const v = await this.loadView(gridId, id);
      if (v) views.push(v);
    }
    return views.sort(byName);
  }

  async deleteView(gridId: string, viewId: string): Promise<void> {
    // Exact keys only: no prefix or suffix matching (#57)
    localStorage.removeItem(this.key("view", gridId, viewId));
    const ids = this.viewIds(gridId);
    if (ids.includes(viewId)) {
      this.setJSON(
        this.key("viewindex", gridId),
        ids.filter((id) => id !== viewId),
      );
    }
    localStorage.removeItem(this.colKey(gridId, viewId));
    if (localStorage.getItem(this.key("default", gridId)) === viewId) {
      localStorage.removeItem(this.key("default", gridId));
    }
  }

  async loadDefaultView(gridId: string): Promise<ViewPreset | null> {
    const viewId = localStorage.getItem(this.key("default", gridId));
    return viewId ? this.loadView(gridId, viewId) : null;
  }

  async setDefaultView(gridId: string, viewId: string): Promise<void> {
    localStorage.setItem(this.key("default", gridId), viewId);
  }
}
