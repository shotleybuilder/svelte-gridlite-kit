/**
 * gridlite-http-conformance --base-url <url> [--header "K: V"]...
 *
 * Exits 0 when every case and protocol check passes, 1 when any fails, and
 * 2 on a usage error or when the server can't be reached.
 */
import { runConformance, type ConformanceReport } from "./runner.js";

const USAGE = `Usage: gridlite-http-conformance --base-url <url> [--header "Name: value"]...

Checks a server against the GridLite HTTP wire protocol. The server must serve
the conformance fixture (fixture.sql in this package) at <url>.`;

export interface Args {
  baseUrl: string;
  headers: Record<string, string>;
}

export function parseArgs(argv: string[]): Args | string {
  let baseUrl: string | undefined;
  const headers: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [flag, inline] = arg.includes("=")
      ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
      : [arg, undefined];
    const value = () => inline ?? argv[++i];
    if (flag === "--base-url") baseUrl = value();
    else if (flag === "--header") {
      const h = value() ?? "";
      const colon = h.indexOf(":");
      if (colon <= 0)
        return `Bad --header ${JSON.stringify(h)}: use "Name: value"`;
      headers[h.slice(0, colon).trim()] = h.slice(colon + 1).trim();
    } else if (flag === "--help" || flag === "-h") return USAGE;
    else return `Unknown argument ${JSON.stringify(arg)}\n\n${USAGE}`;
  }
  if (!baseUrl) return USAGE;
  return { baseUrl, headers };
}

export function formatReport(report: ConformanceReport): string {
  const line = (r: { name: string; ok: boolean; detail?: string }) =>
    `${r.ok ? "✓" : "✗"} ${r.name}${r.ok || !r.detail ? "" : `\n    ${r.detail}`}`;
  return [
    "Cases",
    ...report.cases.map(line),
    "",
    "Protocol",
    ...report.protocol.map(line),
    "",
    `${report.passed} passed, ${report.failed} failed`,
  ].join("\n");
}

export async function main(
  argv: string[],
  out: (s: string) => void = (s) => console.log(s),
  options: { fetch?: typeof fetch } = {},
): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === "string") {
    out(args);
    return 2;
  }
  let report: ConformanceReport;
  try {
    report = await runConformance({ ...args, fetch: options.fetch });
  } catch (e) {
    out(
      `Could not check ${args.baseUrl}: ${e instanceof Error ? e.message : String(e)}`,
    );
    return 2;
  }
  out(formatReport(report));
  return report.failed === 0 ? 0 : 1;
}
