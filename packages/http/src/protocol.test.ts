import { describe, it, expect } from "vitest";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import {
  MAX_ENCODED_DESCRIPTOR,
  QUERY_KINDS,
  canonicalDescriptor,
  decodeDescriptor,
  encodeDescriptor,
  encodeRows,
  encodeValue,
  isKind,
  requestPath,
  type DescriptorOf,
} from "./protocol.js";

const SAMPLES: DescriptorOf = {
  flat: {
    filters: [{ id: "a", field: "dept", operator: "equals", value: "Eng" }],
    filterLogic: "and",
    sorting: [{ column: "id", direction: "asc" }],
    page: 2,
    pageSize: 25,
    globalSearch: "café ✓",
  },
  count: { globalSearch: "x", searchColumns: ["name"] },
  groupSummary: {
    grouping: [
      { column: "dept", aggregations: [{ column: "salary", function: "sum" }] },
    ],
    aggregateFilters: [
      { id: "h", function: "count", operator: "greater_than", value: 1 },
    ],
  },
  groupCount: { grouping: [{ column: "dept" }] },
  groupDetail: { groupValues: [{ column: "dept", value: null }] },
  distinct: { column: "dept" },
  range: { column: "salary" },
};

describe("descriptor round trip", () => {
  for (const kind of QUERY_KINDS) {
    it(`${kind} decodes to its canonical form`, () => {
      const d = encodeDescriptor(SAMPLES[kind]);
      expect(d).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, no padding
      expect(decodeDescriptor(d)).toEqual(canonicalDescriptor(SAMPLES[kind]));
    });
  }

  it("kinds are recognised, others aren't", () => {
    expect(QUERY_KINDS.every(isKind)).toBe(true);
    expect(isKind("introspect")).toBe(true);
    expect(isKind("rows")).toBe(false);
  });
});

describe("canonical form", () => {
  it("equal queries give one URL whatever the key order, ids or undefined", () => {
    const a = {
      pageSize: 10,
      page: 0,
      globalSearch: undefined,
      filters: [
        {
          id: "g1",
          logic: "or",
          children: [
            { id: "c1", field: "dept", operator: "equals", value: "Eng" },
          ],
        },
      ],
    };
    const b = {
      filters: [
        {
          children: [
            { value: "Eng", operator: "equals", field: "dept", id: "zz" },
          ],
          logic: "or",
          id: "other",
        },
      ],
      page: 0,
      pageSize: 10,
    };
    expect(requestPath("flat", a)).toBe(requestPath("flat", b));
  });

  it("keeps an `id` that is data, e.g. a column named id in a value", () => {
    const d = {
      groupValues: [{ column: "id", value: 3 }],
      sorting: [{ column: "id", direction: "asc" }],
    };
    expect(canonicalDescriptor(d)).toEqual(d);
  });

  it("introspect has no d", () => {
    expect(requestPath("introspect")).toBe("introspect");
  });
});

describe("size limit", () => {
  it(`refuses an encoded d over ${MAX_ENCODED_DESCRIPTOR} characters`, () => {
    const big = { globalSearch: "x".repeat(5000) };
    expect(() => requestPath("flat", big)).toThrowError(
      expect.objectContaining({ code: "descriptor_too_large" }),
    );
    expect(() =>
      requestPath("flat", { globalSearch: "x".repeat(4000) }),
    ).not.toThrow();
  });
});

describe("decoding errors are invalid_descriptor", () => {
  const code = (d: string) => {
    try {
      decodeDescriptor(d);
      return "accepted";
    } catch (e) {
      return e instanceof GridLiteQueryError ? e.code : "uncoded";
    }
  };
  it("bad base64url", () => expect(code("a+b/")).toBe("invalid_descriptor"));
  it("bad length", () => expect(code("abcde")).toBe("invalid_descriptor"));
  it("not JSON", () =>
    expect(code(btoa("{nope").replace(/=+$/, ""))).toBe("invalid_descriptor"));
  it("not an object", () => {
    expect(code(encodeDescriptor([1, 2]))).toBe("invalid_descriptor");
    expect(code(encodeDescriptor("x"))).toBe("invalid_descriptor");
  });
  it("empty d", () => expect(code("")).toBe("invalid_descriptor"));
});

describe("values", () => {
  it("NULL and undefined are null", () => {
    expect(encodeValue(null)).toBeNull();
    expect(encodeValue(undefined)).toBeNull();
  });
  it("bigint: a number when safe, a string beyond 2^53", () => {
    expect(encodeValue(42n)).toBe(42);
    expect(encodeValue(2n ** 60n)).toBe("1152921504606846976");
  });
  it("non-finite numbers are strings", () => {
    expect(encodeValue(Number.NaN)).toBe("NaN");
    expect(encodeValue(Infinity)).toBe("Infinity");
  });
  it("NUMERIC strings on number columns", () => {
    expect(encodeValue("95000.00", true)).toBe(95000);
    expect(encodeValue("-0.125", true)).toBe(-0.125);
    expect(encodeValue("12345678901234567890", true)).toBe(
      "12345678901234567890",
    );
    expect(encodeValue("1.2345678901234567", true)).toBe("1.2345678901234567");
    expect(encodeValue("95000.00", false)).toBe("95000.00"); // a text column
    expect(encodeValue("abc", true)).toBe("abc");
  });
  it("a Date is ISO 8601", () => {
    expect(encodeValue(new Date("2020-01-15T00:00:00Z"))).toBe(
      "2020-01-15T00:00:00.000Z",
    );
  });
  it("JSON and text pass through", () => {
    expect(encodeValue({ a: [1, null] })).toEqual({ a: [1, null] });
    expect(encodeValue("Eng")).toBe("Eng");
    expect(encodeValue(true)).toBe(true);
  });
  it("rows are encoded by their fields' types", () => {
    const rows = encodeRows(
      [{ dept: "Eng", _count: 2n, total: "215000", code: "007" }],
      [
        { name: "dept", dataType: "text" },
        { name: "_count", dataType: "number" },
        { name: "total", dataType: "number" },
        { name: "code", dataType: "text" },
      ],
    );
    expect(rows).toEqual([
      { dept: "Eng", _count: 2, total: 215000, code: "007" },
    ]);
  });
});
