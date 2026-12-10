// Cell formatting utilities

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * How the grid shows a value without a `format`: in cells, group headers,
 * the default row detail and the cell menu.
 * - null and undefined: empty
 * - a date at midnight UTC (a SQL `DATE`): `2019-11-01`
 * - any other date (a timestamp): `2019-11-01 14:30` in local time, with seconds when non-zero
 * - objects and arrays (JSON): compact JSON
 * - anything else: `String(value)`
 */
export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    if (
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0
    ) {
      return value.toISOString().slice(0, 10);
    }
    const date = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    const time = `${pad(value.getHours())}:${pad(value.getMinutes())}`;
    const secs = value.getSeconds() ? `:${pad(value.getSeconds())}` : "";
    return `${date} ${time}${secs}`;
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * Format date string to localized format
 */
export function formatDate(dateStr: string | Date, locale = "en-GB"): string {
  if (!dateStr) return "-";
  const date = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  return date.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Format number as currency
 */
export function formatCurrency(
  value: number,
  currency = "GBP",
  locale = "en-GB",
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(value);
}

/**
 * Format number with locale-specific separators
 */
export function formatNumber(value: number, locale = "en-GB"): string {
  return new Intl.NumberFormat(locale).format(value);
}

/**
 * Format number as percentage
 */
export function formatPercent(
  value: number,
  decimals = 1,
  locale = "en-GB",
): string {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value / 100);
}
