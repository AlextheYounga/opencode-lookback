import assert from "node:assert/strict"
import { test } from "node:test"
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import plugin from "../src/plugin.js"
import { fixturePath } from "./support/synthetic-fixture.js"
import { runDb } from "./support/db-command.js"

// Exercise real plugin executors and Node/SQLite children. Only OpenCode's
// registration and permission services are substituted, not query execution.
async function load(options = {}, permission = async () => {}) {
  const tools = new Map()
  const skills = new Map()
  await plugin.setup({
    options: { database: fixturePath, nodePath: process.execPath, ...options },
    tool: { transform: async (edit) => edit({ add: (tool) => tools.set(tool.name, tool) }) },
    skill: { transform: async (edit) => edit({ add: (skill) => skills.set(skill.id, skill) }) },
    permission: { assert: permission },
  })
  return {
    tools,
    skills,
    execute: (name, input = {}, signal = new AbortController().signal) => tools.get(name).execute(input, {
      signal, sessionID: "synthetic-session", agent: "build", messageID: "synthetic-message", id: "synthetic-call",
    }),
  }
}

test("plugin tools discover synthetic history and return the same bounded output as the CLI", async () => {
  const approvals = []
  const app = await load({}, async (request) => approvals.push(request))
  const schema = await app.execute("context_schema")
  assert.match(schema.content, /session_message/)
  assert.doesNotMatch(schema.content, /staged deployment/)
  const sql = "SELECT 'assistant' AS role, 'hello' AS text"
  const result = await app.execute("context_query", { sql })
  assert.equal(result.content, runDb(sql).stdout)
  const clippedSQL = "SELECT 'user' AS role, printf('%.*c', 10000, 'x') AS text"
  for (const format of ["auto", "json", "compact", "markdown"]) {
    const clipped = await app.execute("context_query", { sql: clippedSQL, format, maxChars: 500 })
    assert.ok(clipped.content.length <= 500)
    assert.equal(clipped.content, runDb(clippedSQL, { args: ["--format", format, "--max-chars", "500"] }).stdout)
  }
  assert.equal(approvals[0].action, "context_query")
  assert.deepEqual(approvals[0].resources, [fixturePath])
  const skill = app.skills.get("opencode-lookback")
  assert.match(skill.content, /context_schema/)
  assert.match(skill.content, /context_query/)
  assert.match(skill.content, /FROM session_message m JOIN session_v2 s/)
  assert.match(skill.content, /row_number\(\) OVER/)
  assert.match(skill.content, /FROM part p JOIN message m/)
  assert.doesNotMatch(skill.content, /references\/(?:search-v2|window-v2|search-legacy)\.sql/)
  assert.doesNotMatch(skill.content, /^---/)
})

test("plugin refuses mutations and restricted reads, and valid history reads still work", async () => {
  const directory = mkdtempSync(join(tmpdir(), "context-plugin-policy-"))
  try {
    const database = join(directory, "history.db")
    cpSync(fixturePath, database)
    const app = await load({ database })
    for (const sql of [
      "DELETE FROM session_v2",
      "DROP TABLE session_v2",
      "SELECT * FROM credential",
      "SELECT 1; DELETE FROM session_v2",
      "ATTACH DATABASE ':memory:' AS other",
    ]) {
      await assert.rejects(app.execute("context_query", { sql }))
    }
    const result = await app.execute("context_query", { sql: "SELECT count(*) AS n FROM session_v2", format: "json" })
    assert.deepEqual(JSON.parse(result.content), [{ n: 2 }])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

const endlessSQL = "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n) SELECT sum(x) FROM n"

test("plugin enforces deadlines without blocking the host event loop", async () => {
  const app = await load()
  let ticked = false
  const timer = setTimeout(() => { ticked = true }, 20)
  try {
    await assert.rejects(app.execute("context_query", { sql: endlessSQL, timeoutMs: 250 }), /Query exceeded 250 ms/)
    assert.ok(ticked, "the host event loop must remain responsive while SQLite runs")
    const result = await app.execute("context_query", { sql: "SELECT 1 AS value", format: "json" })
    assert.deepEqual(JSON.parse(result.content), [{ value: 1 }])
  } finally {
    clearTimeout(timer)
  }
})

test("stopping a plugin call cancels its SQLite child promptly", async () => {
  const app = await load()
  const controller = new AbortController()
  const started = Date.now()
  const pending = app.execute("context_query", { sql: endlessSQL, timeoutMs: 10000 }, controller.signal)
  const timer = setTimeout(() => controller.abort(new Error("synthetic cancellation")), 100)
  try {
    await assert.rejects(pending, /synthetic cancellation/)
    assert.ok(Date.now() - started < 5000)
    await assert.rejects(app.execute("context_query", { sql: "SELECT 1" }, controller.signal), /synthetic cancellation/)
  } finally {
    clearTimeout(timer)
  }
})

test("plugin validates options and fails clearly when the configured Node cannot run", async () => {
  const app = await load()
  for (const input of [
    { format: "xml" }, { maxChars: 299 }, { maxChars: 100001 }, { maxChars: 1.5 },
    { timeoutMs: 0 }, { timeoutMs: 10001 },
  ]) {
    await assert.rejects(app.execute("context_query", { sql: "SELECT 1", ...input }), /must be/)
  }
  await assert.rejects(load({ database: "" }), /database must be a nonempty string/)
  const missing = await load({ nodePath: "/nonexistent/synthetic-node" })
  await assert.rejects(missing.execute("context_query", { sql: "SELECT 1" }), /install Node or set OPENCODE_CONTEXT_NODE/)
})

test("denied history permission prevents query execution", async () => {
  const app = await load({ nodePath: "/nonexistent/synthetic-node" }, async () => {
    throw new Error("history access denied")
  })
  await assert.rejects(app.execute("context_query", { sql: "SELECT 1" }), /history access denied/)
  await assert.rejects(app.execute("context_schema"), /history access denied/)
})
