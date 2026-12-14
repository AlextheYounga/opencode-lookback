import { homedir } from "node:os"
import { join } from "node:path"
import { DEFAULT_MAX_CHARS, MAX_CHARS, OUTPUT_FORMATS } from "./serialize.js"

export const DEFAULT_TIMEOUT_MS = 10000
export const MAX_TIMEOUT_MS = 10000
export const SCHEMA_SQL = `SELECT s.name || '(' || group_concat(p.name || ' ' || p.type, ', ') || ')' AS text
  FROM sqlite_schema s JOIN pragma_table_info(s.name) p
  WHERE s.type IN ('table', 'view') AND s.name NOT LIKE 'sqlite_%'
  GROUP BY s.name ORDER BY s.name`

export function resolveDatabasePath() {
  if (process.env.OPENCODE_DB_PATH) return process.env.OPENCODE_DB_PATH
  const data = process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")
  return join(data, "opencode", "opencode.db")
}

// CLI flags and plugin inputs share admission rules, including their bounds.
export function validateQueryOption(name, value) {
  if (name === "format" && !OUTPUT_FORMATS.includes(value)) {
    throw new Error(`--format must be ${OUTPUT_FORMATS.slice(0, -1).join(", ")}, or ${OUTPUT_FORMATS.at(-1)}`)
  }
  if (name === "maxChars" && (!Number.isInteger(value) || value < 300 || value > MAX_CHARS)) {
    throw new Error(`--max-chars must be an integer between 300 and ${MAX_CHARS}`)
  }
  if (name === "timeoutMs" && (!Number.isInteger(value) || value < 1 || value > MAX_TIMEOUT_MS)) {
    throw new Error(`--timeout-ms must be an integer between 1 and ${MAX_TIMEOUT_MS}`)
  }
  return value
}

export function queryOptions({ format = "auto", maxChars = DEFAULT_MAX_CHARS, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    format: validateQueryOption("format", format),
    maxChars: validateQueryOption("maxChars", maxChars),
    timeoutMs: validateQueryOption("timeoutMs", timeoutMs),
  }
}
