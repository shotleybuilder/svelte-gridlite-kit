// Tests only: svelte-gridlite-views' root entry also exports Svelte components,
// which plain Node can't load. The adapter imports only its types; the tests
// need the two storages, so they come straight from their modules.
export { pgliteViewStorage } from "./node_modules/@shotleybuilder/svelte-gridlite-views/dist/storage/pglite.js";
export { localStorageViewStorage } from "./node_modules/@shotleybuilder/svelte-gridlite-views/dist/storage/local.js";
