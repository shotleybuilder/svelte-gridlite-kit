/**
 * PGLite Adapter for GridLite
 *
 * Implements the QueryAdapter interface using PGLite as the database backend.
 * Wraps all PGLite-specific operations: live queries, schema introspection,
 * state persistence, and filter suggestions.
 */

import type { PGlite } from "@electric-sql/pglite";
import type { LiveNamespace } from "@electric-sql/pglite/live";
import type {
  QueryAdapter,
  LiveHandle,
  LiveQueryHandle,
  LiveQueryState as AdapterLiveQueryState,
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
import { mapOidToDataType } from "@shotleybuilder/svelte-gridlite-kit/schema";
import {
  quoteIdentifier,
  resolveFrom,
  buildQuery,
  buildCountQuery,
  buildGroupSummaryQuery,
  buildGroupCountQuery,
  buildGroupDetailQuery,
} from "@shotleybuilder/svelte-gridlite-kit/builder";

import {
  createLiveQueryStore,
  type LiveQueryStore,
  type PGliteWithLive,
} from "./live.js";
import { introspectTable } from "./schema.js";
import { coded } from "./errors.js";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import { runMigrations } from "./migrations.js";
import {
  loadColumnState as loadColumnStateFromDb,
  saveColumnState as saveColumnStateFromDb,
  saveView as saveViewToDb,
  loadView as loadViewFromDb,
  loadViews as loadViewsFromDb,
  deleteView as deleteViewFromDb,
  loadDefaultView as loadDefaultViewFromDb,
  setDefaultView as setDefaultViewFromDb,
} from "./views.js";

// ─── Options ────────────────────────────────────────────────────────────────

export interface PGLiteAdapterOptions {
  /** PGLite instance with the live extension loaded */
  db: PGliteWithLive;
  /** Table name (mutually exclusive with `query`). May be schema-qualified: `"sales.orders"`. */
  table?: string;
  /** Schema of `table` (default `"public"`, or the prefix of a qualified `table`). */
  schema?: string;
  /** Raw SQL query (mutually exclusive with `table`) */
  query?: string;
}

export { PGliteWithLive };

// ─── Adapter Implementation ─────────────────────────────────────────────────

export class PGLiteAdapter implements QueryAdapter {
  private db: PGliteWithLive;
  private table: string | undefined;
  private source: string | undefined;
  private allowedColumns: string[] = [];
  private columns: ColumnMetadata[] = [];

  constructor(options: PGLiteAdapterOptions) {
    if (!options.db) throw new Error("PGLiteAdapter requires a db instance");
    if (!options.table && !options.query) {
      throw new Error("PGLiteAdapter requires either table or query");
    }
    if (options.table && options.query) {
      throw new Error("PGLiteAdapter: table and query are mutually exclusive");
    }

    this.db = options.db;
    this.source = options.query;
    if (options.table) {
      const parts = options.table.split(".");
      if (parts.length > 2 || (parts.length === 2 && options.schema)) {
        throw new Error(
          `PGLiteAdapter: invalid table ${JSON.stringify(options.table)} (use \`table\` with \`schema\`, or "schema.table")`,
        );
      }
      [this.schemaName, this.tableName] =
        parts.length === 2
          ? [parts[0], parts[1]]
          : [options.schema ?? "public", parts[0]];
      // resolveFrom quotes "schema.table" as "schema"."table"
      this.table = `${this.schemaName}.${this.tableName}`;
    }
  }

  private schemaName = "public";
  private tableName = "";

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  async init(): Promise<void> {
    await runMigrations(this.db);

    if (this.table) {
      this.columns = await introspectTable(
        this.db,
        this.tableName,
        this.schemaName,
      );
      if (this.columns.length === 0) {
        throw new Error(
          `PGLiteAdapter: table "${this.schemaName}"."${this.tableName}" not found (or has no columns). ` +
            `Check the table name, and pass \`schema\` for tables outside "public".`,
        );
      }
    } else {
      this.columns = await this.introspectQuery();
      if (this.columns.length === 0) {
        throw new Error("PGLiteAdapter: the query returns no columns");
      }
    }
    this.allowedColumns = this.columns.map((c) => c.name);
  }

  /** Columns of a raw query, from a zero-row run of it (#48). */
  private async introspectQuery(): Promise<ColumnMetadata[]> {
    const from = resolveFrom(undefined, this.source);
    const result = await this.db.query(`SELECT * FROM ${from} LIMIT 0`);
    const oids = [...new Set(result.fields.map((f) => f.dataTypeID))];
    const names = new Map<number, string>();
    if (oids.length > 0) {
      const types = await this.db.query<{ oid: number; t: string }>(
        `SELECT oid::int AS oid, format_type(oid, NULL) AS t FROM pg_type WHERE oid = ANY($1::oid[])`,
        [oids],
      );
      for (const r of types.rows) names.set(r.oid, r.t);
    }
    return result.fields.map((f) => ({
      name: f.name,
      dataType: mapOidToDataType(f.dataTypeID),
      postgresType: names.get(f.dataTypeID) ?? "unknown",
      // A query's result columns carry no nullability or default information
      nullable: true,
      hasDefault: false,
    }));
  }

  destroy(): void {
    // PGLite instance is owned by the consumer, not us
  }

  // ── Schema ────────────────────────────────────────────────────────────────

  async introspect(): Promise<ColumnMetadata[]> {
    return this.columns;
  }

  getAllowedColumns(): string[] {
    return this.allowedColumns;
  }

  // ── Private Helpers ───────────────────────────────────────────────────────

  private resolveSource(): { table?: string; source?: string } {
    return this.table ? { table: this.table } : { source: this.source };
  }

  /** Map PGLite's OID fields to the adapter contract's `dataType` fields. */
  private toAdapterState(
    state: { fields: { name: string; dataTypeID: number }[] } & Omit<
      AdapterLiveQueryState,
      "fields"
    >,
  ): AdapterLiveQueryState {
    const byName = new Map(this.columns.map((c) => [c.name, c.dataType]));
    return {
      ...state,
      fields: state.fields.map((f) => ({
        name: f.name,
        dataType: byName.get(f.name) ?? mapOidToDataType(f.dataTypeID),
      })),
    };
  }

  private liveHandle(store: LiveQueryStore): LiveHandle {
    return {
      subscribe: (cb) => store.subscribe((s) => cb(this.toAdapterState(s))),
      refresh: store.refresh,
      destroy: store.destroy,
    };
  }

  // ── Query Execution ───────────────────────────────────────────────────────

  createLiveQuery(query: QueryDescriptor): LiveQueryHandle {
    const built = buildQuery({
      ...this.resolveSource(),
      ...query,
      allowedColumns: this.allowedColumns,
    });
    const store = createLiveQueryStore(this.db, built.sql, built.params);

    // Wrap the SQL-native store to satisfy the descriptor-based LiveQueryHandle interface
    return {
      ...this.liveHandle(store),
      update: async (newQuery: QueryDescriptor) => {
        const newBuilt = buildQuery({
          ...this.resolveSource(),
          ...newQuery,
          allowedColumns: this.allowedColumns,
        });
        await store.update(newBuilt.sql, newBuilt.params);
      },
    };
  }

  async executeCount(query: CountDescriptor): Promise<number> {
    const built = buildCountQuery({
      ...this.resolveSource(),
      ...query,
      allowedColumns: this.allowedColumns,
    });
    const result = await coded(() =>
      this.db.query<{ total: string }>(built.sql, built.params as any[]),
    );
    return parseInt(result.rows[0]?.total ?? "0", 10);
  }

  createLiveGroupSummary(query: GroupSummaryDescriptor): LiveHandle {
    const built = buildGroupSummaryQuery({
      ...this.resolveSource(),
      ...query,
      allowedColumns: this.allowedColumns,
    });
    return this.liveHandle(
      createLiveQueryStore(this.db, built.sql, built.params),
    );
  }

  async executeGroupCount(query: GroupCountDescriptor): Promise<number> {
    const built = buildGroupCountQuery({
      ...this.resolveSource(),
      ...query,
      allowedColumns: this.allowedColumns,
    });
    const result = await coded(() =>
      this.db.query<{ total: string }>(built.sql, built.params as any[]),
    );
    return parseInt(result.rows[0]?.total ?? "0", 10);
  }

  createLiveGroupDetail(query: GroupDetailDescriptor): LiveHandle {
    const built = buildGroupDetailQuery({
      ...this.resolveSource(),
      ...query,
      allowedColumns: this.allowedColumns,
    });
    return this.liveHandle(
      createLiveQueryStore(this.db, built.sql, built.params),
    );
  }

  // ── State Persistence ─────────────────────────────────────────────────────

  async loadColumnState(
    gridId: string,
    viewId?: string,
  ): Promise<ColumnStateEntry[]> {
    const rows = await loadColumnStateFromDb(this.db, gridId, viewId);
    return rows.map((r) => ({
      name: r.name,
      visible: r.visible,
      width: r.width ?? null,
      position: r.position ?? null,
      label: r.label ?? null,
    }));
  }

  async saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void> {
    await saveColumnStateFromDb(
      this.db,
      gridId,
      columns.map((c) => ({
        name: c.name,
        visible: c.visible,
        width: c.width ?? undefined,
        position: c.position ?? undefined,
        label: c.label,
      })),
      viewId,
    );
  }

  // ── View Persistence ───────────────────────────────────────────────────────

  async saveView(gridId: string, view: ViewPreset): Promise<void> {
    await saveViewToDb(this.db, gridId, view);
  }

  async loadView(gridId: string, viewId: string): Promise<ViewPreset | null> {
    return loadViewFromDb(this.db, gridId, viewId);
  }

  async loadViews(gridId: string): Promise<ViewPreset[]> {
    return loadViewsFromDb(this.db, gridId);
  }

  async deleteView(gridId: string, viewId: string): Promise<void> {
    await deleteViewFromDb(this.db, gridId, viewId);
  }

  async loadDefaultView(gridId: string): Promise<ViewPreset | null> {
    return loadDefaultViewFromDb(this.db, gridId);
  }

  async setDefaultView(gridId: string, viewId: string): Promise<void> {
    await setDefaultViewFromDb(this.db, gridId, viewId);
  }

  // ── Filter Suggestions ────────────────────────────────────────────────────

  async getDistinctValues(column: string): Promise<string[]> {
    const fromClause = resolveFrom(this.table, this.source);
    const quotedCol = quoteIdentifier(column, this.allowedColumns);

    // Determine data type for JSONB detection
    const colMeta = this.columns.find((c) => c.name === column);
    const dataType = colMeta?.dataType;

    let sql: string;
    if (dataType === "json") {
      // jsonb_object_keys errors on arrays and scalars; only objects have keys (#58)
      sql = `SELECT DISTINCT jsonb_object_keys(${quotedCol}) AS val FROM ${fromClause} WHERE jsonb_typeof(${quotedCol}) = 'object' ORDER BY val LIMIT 200`;
    } else {
      sql = `SELECT DISTINCT ${quotedCol}::TEXT AS val FROM ${fromClause} WHERE ${quotedCol} IS NOT NULL ORDER BY val LIMIT 200`;
    }

    try {
      const result = await this.db.query<{ val: string }>(sql);
      return result.rows.map((r) => r.val);
    } catch {
      return [];
    }
  }

  async getNumericRange(
    column: string,
  ): Promise<{ min: number; max: number } | null> {
    // An unknown column is an error, as in getDistinctValues (#70); a
    // non-numeric one simply has no range.
    if (!this.allowedColumns.includes(column)) {
      throw new GridLiteQueryError(
        "unknown_column",
        `Column "${column}" is not in the allowed columns list`,
      );
    }
    const colMeta = this.columns.find((c) => c.name === column);
    if (colMeta?.dataType !== "number") return null;

    const fromClause = resolveFrom(this.table, this.source);
    const quotedCol = quoteIdentifier(column, this.allowedColumns);

    try {
      const sql = `SELECT MIN(${quotedCol})::NUMERIC AS min_val, MAX(${quotedCol})::NUMERIC AS max_val FROM ${fromClause}`;
      const result = await this.db.query<{ min_val: string; max_val: string }>(
        sql,
      );
      const row = result.rows[0];
      if (row && row.min_val != null && row.max_val != null) {
        return { min: Number(row.min_val), max: Number(row.max_val) };
      }
      return null;
    } catch {
      return null;
    }
  }
}

// ─── Factory Function ───────────────────────────────────────────────────────

/**
 * Create a QueryAdapter backed by PGLite.
 *
 * Usage:
 *   const adapter = createPGLiteAdapter({ db, table: 'employees' });
 *   <GridLite {adapter} ... />
 */
export function createPGLiteAdapter(
  options: PGLiteAdapterOptions,
): QueryAdapter {
  return new PGLiteAdapter(options);
}
