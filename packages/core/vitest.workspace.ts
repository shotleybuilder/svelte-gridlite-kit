import { defineWorkspace } from "vitest/config";
import { svelteTesting } from "@testing-library/svelte/vite";

// Two projects so component tests can resolve Svelte's browser build (needed
// to mount components in jsdom) without changing how the Node/PGLite unit
// tests resolve their dependencies.
export default defineWorkspace([
  {
    extends: "./vite.config.ts",
    test: {
      name: "unit",
      include: ["src/**/*.{test,spec}.{js,ts}"],
      exclude: ["src/**/*.svelte.test.ts"],
    },
  },
  {
    extends: "./vite.config.ts",
    plugins: [svelteTesting()],
    test: {
      name: "component",
      include: ["src/**/*.svelte.test.ts"],
      environment: "jsdom",
    },
  },
]);
