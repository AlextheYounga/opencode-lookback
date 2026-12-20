import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runDbJson } from "./support/db-command.js"

const skill = readFileSync(new URL("../skills/opencode-lookback/SKILL.md", import.meta.url), "utf8")
const sqlBlocks = [...skill.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((match) => match[1])
const recipeMarkers = {
  "search-v2": "FROM session_message m JOIN session_v2 s",
  "window-v2": "row_number() OVER",
  "search-legacy": "FROM part p JOIN message m",
}

function recipe(name) {
  const sql = sqlBlocks.find((block) => block.includes(recipeMarkers[name]))
  assert.ok(sql, `Missing ${name} recipe in the bundled skill`)
  return sql
}

test("V2 search finds user and assistant text only in the selected worktree", () => {
  const result = runDbJson(recipe("search-v2"))
  assert.deepEqual(result.rows.map((row) => [row[1], row[4], row[5], row[6]]), [
    ["v2_user", -1, "user", "What is the deployment decision?"],
    ["v2_assistant", 2, "assistant", "Use a staged deployment."],
  ])
})

test("V2 window expands across sequence gaps, preserving text-entry order and excluding tool and reasoning entries", () => {
  const result = runDbJson(recipe("window-v2"))
  assert.deepEqual(result.rows, [
    ["v2_user", 10, -1, "user", "What is the deployment decision?"],
    ["v2_assistant", 20, 2, "assistant", "Use a staged deployment."],
    ["v2_assistant", 20, 3, "assistant", "Keep the rollback ready."],
    ["v2_followup", 30, -1, "user", "Confirmed."],
  ])
})

test("legacy recipe returns a source-addressed excerpt", () => {
  const result = runDbJson(recipe("search-legacy"))
  assert.deepEqual(result.rows, [[
    "legacy_main", "legacy_match", "part_legacy_match", 3, "assistant",
    'A semantic renderer preserves text.\n\nUse "projection-first" queries.',
  ]])
})
