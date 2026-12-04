import assert from "node:assert/strict"
import { test } from "node:test"
import { runDbJson } from "./support/db-command.js"

test("preserves safe integers as numbers and larger SQLite integers as exact decimal strings", () => {
  const result = runDbJson(`SELECT 42 AS small, 9007199254740991 AS safe,
    9223372036854775807 AS maximum, -9223372036854775808 AS minimum,
    1.5 AS real, '42' AS text`)
  assert.deepEqual(result.rows, [[42, 9007199254740991,
    "9223372036854775807", "-9223372036854775808", 1.5, "42"]])
})
