import { describe, it, expect } from "vitest";
import { z as z4 } from "zod/v4";
import { z as z3 } from "zod/v3";
import { deriveColumnsFromZodSchema } from "./schema.js";

const summary = (schema: { shape: Record<string, unknown> }) =>
  Object.fromEntries(
    deriveColumnsFromZodSchema(schema).map((c) => [
      c.name,
      `${c.dataType}${c.nullable ? "?" : ""}${c.hasDefault ? "=" : ""}`,
    ]),
  );

const EXPECTED = {
  id: "number",
  name: "text",
  email: "text?",
  score: "number?",
  active: "boolean=",
  joined: "date",
  role: "text",
  tags: "json",
  meta: "json?",
  big: "number",
};

describe("deriveColumnsFromZodSchema (#54.7)", () => {
  it("Zod 4 schemas keep their types and nullability", () => {
    const schema = z4.object({
      id: z4.int(),
      name: z4.string().min(1),
      email: z4.email().optional(),
      score: z4.number().nullable(),
      active: z4.boolean().default(true),
      joined: z4.date(),
      role: z4.enum(["admin", "user"]),
      tags: z4.array(z4.string()),
      meta: z4.record(z4.string(), z4.unknown()).nullish(),
      big: z4.bigint(),
    });
    expect(summary(schema)).toEqual(EXPECTED);
  });

  it("Zod 3 schemas still work", () => {
    const schema = z3.object({
      id: z3.number().int(),
      name: z3.string().refine((s) => s.length > 0),
      email: z3.string().email().optional(),
      score: z3.number().nullable(),
      active: z3.boolean().default(true),
      joined: z3.date(),
      role: z3.enum(["admin", "user"]),
      tags: z3.array(z3.string()),
      meta: z3.record(z3.unknown()).nullish(),
      big: z3.bigint(),
    });
    expect(summary(schema)).toEqual(EXPECTED);
  });

  it("pipes and transforms use the stored (input) type", () => {
    const schema = z4.object({
      n: z4.string().transform((s) => s.length),
      d: z4.string().pipe(z4.coerce.date()),
    });
    expect(summary(schema)).toEqual({ n: "text", d: "text" });
  });
});
