#!/usr/bin/env node

import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"

import { DEFAULT_MAX_CHARS, MAX_CHARS, OUTPUT_FORMATS } from "./serialize.js"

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

  const sql = parsed.schema
    ? `SELECT s.name || '(' || group_concat(p.name || ' ' || p.type, ', ') || ')' AS text
       FROM sqlite_schema s JOIN pragma_table_info(s.name) p
       WHERE s.type IN ('table', 'view') AND s.name NOT LIKE 'sqlite_%'
       GROUP BY s.name ORDER BY s.name`
    : parsed.query ?? readQueryFromStdin()
  const [major, minor] = process.versions.node.split(".").map(Number)
  if (major < 24 || (major === 24 && minor < 12) || (major === 25 && minor < 1)) {
    throw new Error("opencode-context requires Node.js 24.12+ (25.x requires 25.1+)")
  }
  const result = spawnSync(process.execPath, [
    "--disable-warning=ExperimentalWarning",
    fileURLToPath(new URL("./query-runner.js", import.meta.url)),
  ], {
    input: JSON.stringify({ database: parsed.database, sql, format: parsed.format, maxChars: parsed.maxChars }),
    encoding: "utf8",
    timeout: parsed.timeoutMs,
    maxBuffer: MAX_CHARS * 4 + 1024,
  })
  if (result.error?.code === "ETIMEDOUT") {
    throw new Error(`Query exceeded ${parsed.timeoutMs} ms; narrow the query or increase --timeout-ms`)
  }
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.trim() || `Query process exited with ${result.signal ?? result.status}`)
  process.stdout.write(result.stdout)
}

function parseDbArguments(args) {
  const options = {
    database: resolveDatabasePath(),
    format: "auto",
    maxChars: DEFAULT_MAX_CHARS,
    timeoutMs: 10000,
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
      options.format = requiredValue(args, ++index, argument)
      if (!OUTPUT_FORMATS.includes(options.format)) {
        throw new Error(`--format must be ${OUTPUT_FORMATS.slice(0, -1).join(", ")}, or ${OUTPUT_FORMATS.at(-1)}`)
      }
      continue
    }
    if (argument === "--max-chars") {
      options.maxChars = Number(requiredValue(args, ++index, argument))
      if (!Number.isInteger(options.maxChars) || options.maxChars < 300 || options.maxChars > MAX_CHARS) {
        throw new Error(`--max-chars must be an integer between 300 and ${MAX_CHARS}`)
      }
      continue
    }
    if (argument === "--timeout-ms") {
      options.timeoutMs = Number(requiredValue(args, ++index, argument))
      if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 600000) {
        throw new Error("--timeout-ms must be an integer between 1 and 600000")
      }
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

function resolveDatabasePath() {
  if (process.env.OPENCODE_DB_PATH) return process.env.OPENCODE_DB_PATH
  const data = process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")
  return join(data, "opencode", "opencode.db")
}

function helpText() {
  return `opencode-context

Usage:
  opencode-context db <query> [--format ${OUTPUT_FORMATS.join("|")}] [--max-chars N]
  opencode-context db path
  opencode-context db schema [--database PATH]

Retrieval: inspect schema, select IDs and substr(text, ...) excerpts, then
query a small chronological window around a chosen match. Use ORDER BY and
LIMIT/OFFSET for stable paging. See skills/opencode-context/SKILL.md.

Options:
  --database PATH   Query a specific SQLite database
  --raw             Return selected rows as JSON without semantic rendering
  --format FORMAT   Default: auto (conversation text as Markdown; other rows compact)
  --max-chars N     Bound every output format (default: ${DEFAULT_MAX_CHARS}, maximum: ${MAX_CHARS})
  --timeout-ms N    Kill a query exceeding N ms (default: 10000, maximum: 600000)
  --help, -h        Show help
  --version, -v     Show version
`
}
