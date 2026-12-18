import { defineConfig } from "vitest/config";
import path from "path";

// Resolve workspace packages to source, so tests run against current code.
const core = (p: string) => path.resolve(__dirname, "../core/src/lib", p);

export default defineConfig({
  resolve: {
    alias: {
      "@shotleybuilder/svelte-gridlite-kit/types": core("types.ts"),
      "@shotleybuilder/svelte-gridlite-kit/schema": core("query/schema.ts"),
      "@shotleybuilder/svelte-gridlite-kit/adapter": core("adapter.ts"),
      "@shotleybuilder/svelte-gridlite-kit/builder": core("query/builder.ts"),
      "@shotleybuilder/svelte-gridlite-kit/errors": core("errors.ts"),
      "@shotleybuilder/svelte-gridlite-kit": core("index.ts"),
      "@shotleybuilder/gridlite-adapter-http/server": path.resolve(
        __dirname,
        "../http/src/server.ts",
      ),
      "@shotleybuilder/gridlite-adapter-http": path.resolve(
        __dirname,
        "../http/src/index.ts",
      ),
      "@shotleybuilder/gridlite-adapter-pglite": path.resolve(
        __dirname,
        "../pglite/src/index.ts",
      ),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
