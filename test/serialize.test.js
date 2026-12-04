import assert from "node:assert/strict"
import { test } from "node:test"

import { serializeResult } from "../src/serialize.js"

test("omits truncation metadata when a bounded compact result fits", () => {
  const output = serializeResult(
    { columns: ["id", "title"], rows: [[1, "Example"]] },
    { format: "compact", maxChars: 200 },
  )

  assert.deepEqual(JSON.parse(output), {
    columns: ["id", "title"],
    rows: [[1, "Example"]],
  })
})

test("preserves complete text when it fits, without a per-cell quota", () => {
  const text = "x".repeat(5000)
  assert.equal(serializeResult({ columns: ["text"], rows: [[text]] }), text)
  for (const format of ["compact", "json", "markdown"]) {
    const output = serializeResult({ columns: ["role", "text"], rows: [["assistant", text]] }, { format })
    assert.ok(output.includes(text))
    assert.ok(!output.includes("truncated"))
  }
})

test("clips only an oversized first row and reports omitted rows within every format's budget", () => {
  for (const format of ["auto", "compact", "json", "markdown"]) {
    const output = serializeResult({ columns: ["role", "text"], rows: [
      ["assistant", '"\\\n🙂'.repeat(5000)], ["user", "Next message"],
    ] }, { format, maxChars: 1000 })
    assert.ok(output.length + 1 <= 1000)
    assert.match(output, /clippedCells/)
    assert.match(output, /rowsOmitted/)
    assert.ok(!output.includes("Next message"))
    if (format === "json" || format === "compact") assert.doesNotThrow(() => JSON.parse(output))
  }
})

test("makes room for omission metadata when the first row nearly fills the budget", () => {
  const output = serializeResult({ columns: ["text"], rows: [["x".repeat(990)], ["y".repeat(100)]] }, { maxChars: 1000 })
  assert.ok(output.length + 1 <= 1000)
  assert.match(output, /"rowsOmitted":1/)
  assert.match(output, /"clippedCells":\[\[0,0\]\]/)
})

test("clips a single oversized result within small and large budgets without omitting rows", () => {
  for (const format of ["auto", "compact", "json", "markdown"]) {
    for (const maxChars of [300, 500, 1000, 12000]) {
      const output = serializeResult({ columns: ["role", "text"], rows: [["assistant", "🙂\"\\\n".repeat(5000)]] }, { format, maxChars })
      assert.ok(output.length + 1 <= maxChars)
      assert.match(output, /"rowsOmitted":\s*0/)
      assert.match(output, /"rowsOmittedIsLowerBound":\s*false/)
      if (format === "json" || format === "compact") assert.doesNotThrow(() => JSON.parse(output))
    }
  }
})

// Sweeps format, budget, row count, and text length, including multibyte,
// quote, backslash, and newline content, so clipping and omission invariants
// hold across combinations rather than only hand-picked cases.
test("keeps every format within every budget across varied row shapes and lengths", () => {
  for (const format of ["auto", "compact", "json", "markdown"]) {
    for (const maxChars of [300, 500, 1000, 12000]) {
      for (const rowCount of [1, 2, 8, 50]) {
        for (const length of [0, 1, 50, 499, 5000, 20000]) {
          const rows = Array.from({ length: rowCount }, (_, index) => [
            index % 2 ? "user" : "assistant",
            '🙂"\\\n'.repeat(Math.ceil(length / 5)).slice(0, length),
          ])
          const output = serializeResult({ columns: ["role", "text"], rows }, { format, maxChars })
          assert.ok(
            output.length + 1 <= maxChars,
            `Budget exceeded: format=${format} maxChars=${maxChars} rowCount=${rowCount} length=${length}`,
          )
          if (format === "json" || format === "compact") {
            assert.doesNotThrow(
              () => JSON.parse(output),
              `Invalid JSON: format=${format} maxChars=${maxChars} rowCount=${rowCount} length=${length}`,
            )
          }
        }
      }
    }
  }
})
