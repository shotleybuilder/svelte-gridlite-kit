import { describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import { toQueryError, coded } from "./errors.js";

describe("toQueryError (#70)", () => {
  it("maps a SQLSTATE class 22 error to invalid_descriptor", () => {
    const pg = Object.assign(new Error("invalid input syntax"), {
      code: "22P02",
    });
    const e = toQueryError(pg);
    expect(e).toBeInstanceOf(GridLiteQueryError);
    expect((e as GridLiteQueryError).code).toBe("invalid_descriptor");
    expect(e.message).toBe("invalid input syntax");
  });

  it("leaves other database errors uncoded", () => {
    const pg = Object.assign(new Error("relation missing"), { code: "42P01" });
    expect(toQueryError(pg)).toBe(pg);
    expect(toQueryError("boom")).toBeInstanceOf(Error);
  });

  it("codes a real Postgres data exception", async () => {
    const db = await PGlite.create();
    try {
      await expect(
        coded(() => db.query("SELECT $1::integer", ["abc"])),
      ).rejects.toMatchObject({ code: "invalid_descriptor" });
    } finally {
      await db.close();
    }
  });
});
