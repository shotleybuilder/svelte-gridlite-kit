// Public API for @shotleybuilder/gridlite-http-conformance (#70)
export { COLUMNS, ROWS, TABLE, fixtureSql, type Employee } from "./data.js";
export { CASES } from "./cases.js";
export {
  runCase,
  comparable,
  type Case,
  type Outcome,
  type Comparable,
  type RunnableAdapter,
} from "./run.js";
export {
  loadExpected,
  asJson,
  EXPECTED_URL,
  type ExpectedFile,
} from "./expected.js";
export {
  runProtocolChecks,
  type CheckResult,
  type CheckContext,
} from "./protocol-checks.js";
export {
  runConformance,
  forCap,
  MIN_CAP,
  type ConformanceOptions,
  type ConformanceReport,
} from "./runner.js";
export { main, parseArgs, formatReport } from "./cli.js";
