import assert from "node:assert/strict"
import { test } from "node:test"
import { runDb } from "./support/db-command.js"

test("CLI kills a query that never yields a result and remains usable afterwards", () => {
  const sql = `WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n)
    SELECT sum(x) FROM n`
  const started = Date.now()
  const result = runDb(sql, { args: ["--timeout-ms", "250"] })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Query exceeded 250 ms/)
  assert.equal(result.stdout, "")
  assert.ok(Date.now() - started < 10000)
  const next = runDb("SELECT 1 AS value")
  assert.equal(next.status, 0, next.stderr)
})

test("CLI rejects invalid query deadlines", () => {
  for (const value of ["0", "-1", "1.5", "NaN", "10001"]) {
    const result = runDb("SELECT 1", { args: ["--timeout-ms", value] })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /--timeout-ms must be an integer between 1 and 10000/)
  }
})

test("CLI accepts the maximum query deadline", () => {
  const result = runDb("SELECT 1 AS value", { args: ["--timeout-ms", "10000"] })
  assert.equal(result.status, 0, result.stderr)
})
