/**
 * schema.ts — Derive ColumnMetadata from Zod schemas or explicit column lists.
 *
 * Since TanStack DB collections don't have information_schema like Postgres,
 * consumers must provide either explicit ColumnMetadata[] or a Zod schema
 * from which we can derive column metadata at runtime.
 */

import type {
  ColumnMetadata,
  ColumnDataType,
} from "@shotleybuilder/svelte-gridlite-kit/types";

/**
 * A Zod schema node, v3 or v4. Read structurally so the adapter has no
 * runtime dependency on zod:
 *   - Zod 3: `node._def.typeName` ("ZodString", "ZodOptional", ...)
 *   - Zod 4: `node._zod.def.type` ("string", "optional", ...), also exposed
 *     as `node.def.type`
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ZodNode = any;

interface ZodObjectLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  shape: Record<string, any>;
}

/**
 * Derive ColumnMetadata[] from a Zod object schema (Zod 3 or Zod 4).
 *
 * Maps Zod types to GridLite data types:
 *   string, enum, literal, other   → 'text'
 *   number, bigint                 → 'number'
 *   boolean                        → 'boolean'
 *   date                           → 'date'
 *   object, array, record          → 'json'
 * optional/nullable wrappers mark the column nullable; default sets hasDefault.
 */
export function deriveColumnsFromZodSchema(
  schema: ZodObjectLike,
): ColumnMetadata[] {
  return Object.entries(schema.shape).map(([name, field]) => {
    const { dataType, nullable, hasDefault } = resolve(field);
    return { name, dataType, postgresType: "unknown", nullable, hasDefault };
  });
}

/** Normalised type name: Zod 4's `type`, or Zod 3's typeName without "Zod". */
function typeOf(node: ZodNode): { type: string; def: ZodNode } {
  const v4 =
    node?._zod?.def ??
    (typeof node?.def?.type === "string" ? node.def : undefined);
  if (v4) return { type: String(v4.type).toLowerCase(), def: v4 };
  const def = node?._def ?? {};
  const name = String(def.typeName ?? "");
  return { type: name.replace(/^Zod/, "").toLowerCase(), def };
}

function resolve(
  node: ZodNode,
  depth = 0,
): {
  dataType: ColumnDataType;
  nullable: boolean;
  hasDefault: boolean;
} {
  const { type, def } = typeOf(node);
  if (depth > 20)
    return { dataType: "text", nullable: false, hasDefault: false };

  switch (type) {
    case "optional":
    case "nullable":
    case "nullish": {
      const inner = def.innerType ? resolve(def.innerType, depth + 1) : null;
      return {
        dataType: inner?.dataType ?? "text",
        nullable: true,
        hasDefault: inner?.hasDefault ?? false,
      };
    }
    case "default":
    case "prefault":
    case "catch": {
      const inner = def.innerType ? resolve(def.innerType, depth + 1) : null;
      return {
        dataType: inner?.dataType ?? "text",
        nullable: inner?.nullable ?? false,
        hasDefault: type !== "catch" || (inner?.hasDefault ?? false),
      };
    }
    case "readonly":
    case "branded":
    case "lazy":
      return def.innerType
        ? resolve(def.innerType, depth + 1)
        : resolve(def.getter?.(), depth + 1);
    case "effects": // Zod 3 refine/transform
      return resolve(def.schema, depth + 1);
    case "pipe":
    case "pipeline": // Zod 4 pipe / Zod 3 pipeline: the input type is what's stored
      return resolve(def.in, depth + 1);
    case "string":
    case "enum":
    case "nativeenum":
    case "literal":
      return { dataType: "text", nullable: false, hasDefault: false };
    case "number":
    case "int":
    case "bigint":
      return { dataType: "number", nullable: false, hasDefault: false };
    case "boolean":
      return { dataType: "boolean", nullable: false, hasDefault: false };
    case "date":
      return { dataType: "date", nullable: false, hasDefault: false };
    case "object":
    case "array":
    case "record":
    case "tuple":
    case "map":
    case "set":
      return { dataType: "json", nullable: false, hasDefault: false };
    default:
      return { dataType: "text", nullable: false, hasDefault: false };
  }
}
