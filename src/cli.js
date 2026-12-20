#!/usr/bin/env node

import { readFileSync } from "node:fs"
import { DEFAULT_MAX_CHARS, MAX_CHARS, OUTPUT_FORMATS } from "./serialize.js"
import { DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS, resolveDatabasePath, SCHEMA_SQL, validateQueryOption } from "./query-options.js"
import { runQuerySync } from "./query-process.js"

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
)

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`Error: ${error.message}\n`)
  process.exitCode = 1
})

async function main(args) {
  if (args.includes("--version") || args.includes("-v")) {
    process.stdout.write(`${version}\n`)
    return
  }
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    process.stdout.write(helpText())
    return
  }
  if (args[0] !== "db") throw new Error(`Unknown command: ${args[0]}`)

  const parsed = parseDbArguments(args.slice(1))
  if (parsed.path) {
    process.stdout.write(`${parsed.database}\n`)
    return
  }

  const sql = parsed.schema ? SCHEMA_SQL : parsed.query ?? readQueryFromStdin()
  const [major, minor] = process.versions.node.split(".").map(Number)
  if (major < 24 || (major === 24 && minor < 12) || (major === 25 && minor < 1)) {
    throw new Error("opencode-lookback requires Node.js 24.12+ (25.x requires 25.1+)")
  }
  process.stdout.write(runQuerySync({ ...parsed, sql }))
}

function parseDbArguments(args) {
  const options = {
    database: resolveDatabasePath(),
    format: "auto",
    maxChars: DEFAULT_MAX_CHARS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    path: false,
    schema: false,
    query: undefined,
  }

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === "--raw") {
      options.format = "json"
      continue
    }
    if (argument === "path" && options.query === undefined) {
      options.path = true
      continue
    }
    if (argument === "schema" && options.query === undefined) {
      options.schema = true
      continue
    }
    if (argument === "--database") {
      options.database = requiredValue(args, ++index, argument)
      continue
    }
    if (argument === "--format") {
      options.format = validateQueryOption("format", requiredValue(args, ++index, argument))
      continue
    }
    if (argument === "--max-chars") {
      options.maxChars = validateQueryOption("maxChars", Number(requiredValue(args, ++index, argument)))
      continue
    }
    if (argument === "--timeout-ms") {
      options.timeoutMs = validateQueryOption("timeoutMs", Number(requiredValue(args, ++index, argument)))
      continue
    }
    if (argument.startsWith("-")) throw new Error(`Unknown option: ${argument}`)
    if (options.query !== undefined) throw new Error("Only one SQL query argument is allowed")
    options.query = argument
  }

  return options
}

function requiredValue(args, index, option) {
  const value = args[index]
  if (value === undefined) throw new Error(`${option} requires a value`)
  return value
}

function readQueryFromStdin() {
  if (process.stdin.isTTY) throw new Error("Provide a SQL query argument or pipe one on stdin")
  return readFileSync(0, "utf8")
}

function helpText() {
  return `opencode-lookback

Usage:
  opencode-lookback db <query> [--format ${OUTPUT_FORMATS.join("|")}] [--max-chars N]
  opencode-lookback db path
  opencode-lookback db schema [--database PATH]

Retrieval: inspect schema, select IDs and substr(text, ...) excerpts, then
query a small chronological window around a chosen match. Use ORDER BY and
LIMIT/OFFSET for stable paging. See the opencode-lookback skill for SQL recipes.

Options:
  --database PATH   Query a specific SQLite database
  --raw             Return selected rows as JSON without semantic rendering
  --format FORMAT   Default: auto (conversation text as Markdown; other rows compact)
  --max-chars N     Bound every output format (default: ${DEFAULT_MAX_CHARS}, maximum: ${MAX_CHARS})
  --timeout-ms N    Kill a query exceeding N ms (default: ${DEFAULT_TIMEOUT_MS}, maximum: ${MAX_TIMEOUT_MS})
  --help, -h        Show help
  --version, -v     Show version
`
}
