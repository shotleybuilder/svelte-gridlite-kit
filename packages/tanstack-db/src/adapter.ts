/**
 * adapter.ts — TanStackDBAdapter
 *
 * Implements the QueryAdapter interface over a TanStack DB collection.
 * TanStack DB keeps the filtered row set live; sorting, grouping, HAVING and
 * pagination are applied by engine.ts with the same semantics as the SQL the
 * PGLite adapter runs (enforced by packages/conformance).
 */

import type { Collection } from "@tanstack/db";
import type {
  QueryAdapter,
  LiveHandle,
  LiveQueryHandle,
  ColumnStateEntry,
  QueryDescriptor,
  CountDescriptor,
  GroupSummaryDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type {
  ColumnMetadata,
  ViewPreset,
} from "@shotleybuilder/svelte-gridlite-kit/types";
import {
  compileGroupValues,
  compilePredicate,
  distinctValues,
  groupRows,
  makeSchema,
  numericRange,
  paginate,
  sortFlat,
  type Predicate,
  type Row,
  type Schema,
} from "./engine.js";
import {
  createDerivedHandle,
  SharedSources,
  snapshot,
  type CompiledQuery,
} from "./live.js";
import { deriveColumnsFromZodSchema } from "./schema.js";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import { InMemoryStorage, type StorageProvider } from "./storage.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyCollection = Collection<any, any, any, any, any>;

export interface TanStackDBAdapterOptions {
  /** TanStack DB Collection to query against */
  collection: AnyCollection;
  /** Explicit column metadata (required unless schema is provided) */
  columns?: ColumnMetadata[];
  /** Zod schema (v3 or v4) for automatic column derivation (alternative to columns) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema?: { shape: Record<string, any> };
  /** State persistence provider (defaults to InMemoryStorage) */
  storage?: StorageProvider;
}

export class TanStackDBAdapter implements QueryAdapter {
  private collection: AnyCollection;
  private columns: ColumnMetadata[] = [];
  private allowedColumns: string[] = [];
  private schema: Schema = makeSchema([]);
  private storage: StorageProvider;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private schemaOption?: { shape: Record<string, any> };
  private columnsOption?: ColumnMetadata[];
  /** Flat queries over the same filters and sort share one live collection (#64). */
  private sources: SharedSources;

  constructor(options: TanStackDBAdapterOptions) {
    if (!options.collection) {
      throw new Error("TanStackDBAdapter requires a collection");
    }
    if (!options.columns && !options.schema) {
      throw new Error("TanStackDBAdapter requires either columns or schema");
    }
    this.collection = options.collection;
    this.columnsOption = options.columns;
    this.schemaOption = options.schema;
    this.storage = options.storage ?? new InMemoryStorage();
    this.sources = new SharedSources(this.collection);
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  async init(): Promise<void> {
    if (this.columnsOption) {
      this.columns = this.columnsOption;
    } else if (this.schemaOption) {
      this.columns = deriveColumnsFromZodSchema(this.schemaOption);
    }
    if (this.columns.length === 0) {
      // The contract: init() rejects when no columns can be found (#58)
      throw new Error(
        "TanStackDBAdapter: no columns (pass `columns` or a Zod object `schema`)",
      );
    }
    this.allowedColumns = this.columns.map((c) => c.name);
    this.schema = makeSchema(this.columns);
  }

  destroy(): void {
    // Nothing to clean up at adapter level;
    // individual live query handles clean up via their own destroy()
  }

  // ─── Schema ───────────────────────────────────────────────────────────────

  async introspect(): Promise<ColumnMetadata[]> {
    return this.columns;
  }

  getAllowedColumns(): string[] {
    return this.allowedColumns;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private get fields() {
    return this.columns.map((c) => ({ name: c.name, dataType: c.dataType }));
  }

  private live<D>(
    descriptor: D,
    compile: (d: D) => CompiledQuery,
  ): LiveQueryHandle {
    return createDerivedHandle({
      collection: this.collection,
      fields: this.fields,
      compile,
      descriptor,
      sources: this.sources,
    });
  }

  private predicate(q: CountDescriptor): Predicate {
    return compilePredicate(q, this.schema);
  }

  // ─── Query Execution ──────────────────────────────────────────────────────

  createLiveQuery(query: QueryDescriptor): LiveQueryHandle {
    return this.live(query, (q) => {
      const predicate = this.predicate(q);
      // Validate sort columns up front so bad input fails like it does in SQL
      sortFlat([], q.sorting, this.schema);
      paginate([], q.page, q.pageSize);
      const prepare = (rows: Row[]) => sortFlat(rows, q.sorting, this.schema);
      const slice = (sorted: Row[]) => paginate(sorted, q.page, q.pageSize);
      return {
        predicate,
        derive: (rows) => slice(prepare(rows)),
        share: {
          key: JSON.stringify([
            q.filters ?? [],
            q.filterLogic ?? "and",
            q.globalSearch ?? "",
            q.searchColumns ?? null,
            q.sorting ?? [],
          ]),
          prepare,
          slice,
          unfiltered: !q.filters?.length && !q.globalSearch,
        },
      };
    });
  }

  async executeCount(query: CountDescriptor): Promise<number> {
    return (await snapshot(this.collection, this.predicate(query))).length;
  }

  createLiveGroupSummary(query: GroupSummaryDescriptor): LiveHandle {
    return this.live(query, (q) => {
      const predicate = this.predicate(q);
      groupRows([], q, this.schema); // validate
      return { predicate, derive: (rows) => groupRows(rows, q, this.schema) };
    });
  }

  async executeGroupCount(query: GroupCountDescriptor): Promise<number> {
    const rows = await snapshot(this.collection, this.predicate(query));
    return groupRows(
      rows,
      { grouping: query.grouping, aggregateFilters: query.aggregateFilters },
      this.schema,
    ).length;
  }

  createLiveGroupDetail(query: GroupDetailDescriptor): LiveHandle {
    return this.live(query, (q) => {
      const filter = this.predicate(q);
      const inGroup = compileGroupValues(q.groupValues, this.schema);
      sortFlat([], q.sorting, this.schema);
      return {
        predicate: (row) => inGroup(row) && filter(row),
        derive: (rows) => sortFlat(rows, q.sorting, this.schema),
      };
    });
  }

  // ─── Filter Suggestions ───────────────────────────────────────────────────

  async getDistinctValues(column: string): Promise<string[]> {
    if (!this.allowedColumns.includes(column)) {
      throw new GridLiteQueryError(
        "unknown_column",
        `Column "${column}" is not in the allowed columns list`,
      );
    }
    return distinctValues(
      await snapshot(this.collection, () => true),
      column,
      this.schema,
    );
  }

  async getNumericRange(
    column: string,
  ): Promise<{ min: number; max: number } | null> {
    if (!this.allowedColumns.includes(column)) {
      throw new GridLiteQueryError(
        "unknown_column",
        `Column "${column}" is not in the allowed columns list`,
      );
    }
    return numericRange(
      await snapshot(this.collection, () => true),
      column,
      this.schema,
    );
  }

  // ─── State Persistence (delegated to StorageProvider) ─────────────────────

  async loadColumnState(
    gridId: string,
    viewId?: string,
  ): Promise<ColumnStateEntry[]> {
    return this.storage.loadColumnState(gridId, viewId);
  }

  async saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void> {
    await this.storage.saveColumnState(gridId, columns, viewId);
  }

  async saveView(gridId: string, view: ViewPreset): Promise<void> {
    await this.storage.saveView(gridId, view);
  }

  async loadView(gridId: string, viewId: string): Promise<ViewPreset | null> {
    return this.storage.loadView(gridId, viewId);
  }

  async loadViews(gridId: string): Promise<ViewPreset[]> {
    return this.storage.loadViews(gridId);
  }

  async deleteView(gridId: string, viewId: string): Promise<void> {
    await this.storage.deleteView(gridId, viewId);
  }

  async loadDefaultView(gridId: string): Promise<ViewPreset | null> {
    return this.storage.loadDefaultView(gridId);
  }

  async setDefaultView(gridId: string, viewId: string): Promise<void> {
    await this.storage.setDefaultView(gridId, viewId);
  }
}

/**
 * Factory function for creating a TanStack DB adapter.
 */
export function createTanStackDBAdapter(
  options: TanStackDBAdapterOptions,
): QueryAdapter {
  return new TanStackDBAdapter(options);
}
