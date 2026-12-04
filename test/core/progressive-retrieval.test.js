import assert from "node:assert/strict"
import { test } from "node:test"

import { runDbJson } from "../support/db-command.js"

const findPassageSql = `
  SELECT
    p.message_id,
    p.session_id,
    substr(json_extract(p.data, '$.text'), 1, 120) AS excerpt
  FROM part p
  WHERE json_extract(p.data, '$.type') = 'text'
    AND json_extract(p.data, '$.text') LIKE '%semantic renderer%'
  ORDER BY p.time_created
`

// doc: docs/specs/context-query-tool.md#finds-and-expands-only-relevant-conversation-context
test("identifies_and_expands_only_relevant_conversation_context", () => {
  const matches = runDbJson(findPassageSql)

  assert.deepEqual(matches, {
    columns: ["message_id", "session_id", "excerpt"],
    rows: [
      [
        "legacy_match",
        "legacy_main",
        'A semantic renderer preserves text.\n\nUse "projection-first" queries.',
      ],
    ],
  })

  const [messageId, sessionId] = matches.rows[0]
  const context = runDbJson(contextWindowSql(sessionId, messageId))

  assert.deepEqual(context, {
    columns: ["message_id", "role", "text"],
    rows: [
      [
        "legacy_question",
        "user",
        'Strip metadata, but keep "quotes".\n\n```sql\nSELECT 1;\n```',
      ],
      [
        "legacy_match",
        "assistant",
        'A semantic renderer preserves text.\n\nUse "projection-first" queries.',
      ],
      [
        "legacy_neighbor",
        "assistant",
        "Expand only the neighboring messages.",
      ],
    ],
  })
})

function contextWindowSql(sessionId, messageId) {
  return `
    WITH texts AS (
      SELECT p.message_id, json_extract(m.data, '$.role') AS role,
        json_extract(p.data, '$.text') AS text, p.time_created
      FROM part p JOIN message m ON m.id = p.message_id
      WHERE p.session_id = '${sessionId}'
        AND json_extract(p.data, '$.type') = 'text'
    ), numbered AS (
      SELECT *, row_number() OVER (ORDER BY time_created, message_id) AS position
      FROM texts
    ), anchor AS (
      SELECT position FROM numbered WHERE message_id = '${messageId}'
    )
    SELECT n.message_id, n.role, substr(n.text, 1, 80) AS text
    FROM numbered n, anchor a
    WHERE n.position BETWEEN a.position - 1 AND a.position + 1
    ORDER BY n.position
  `
}
