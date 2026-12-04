import { readFileSync } from "node:fs"
import { executeReadQuery } from "./query.js"
import { serializeResult } from "./serialize.js"

try {
  const { database, sql, format, maxChars } = JSON.parse(readFileSync(0, "utf8"))
  const output = executeReadQuery(database, sql, (result) => serializeResult(result, { format, maxChars }))
  process.stdout.write(`${output}\n`)
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
}
