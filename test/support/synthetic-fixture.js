import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

const directory = mkdtempSync(join(tmpdir(), "opencode-lookback-fixture-"))
export const fixturePath = join(directory, "history.db")
process.on("exit", () => rmSync(directory, { recursive: true, force: true }))

const database = new DatabaseSync(fixturePath)
try {
  database.exec(`
    CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, directory TEXT, title TEXT);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
    CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, directory TEXT, title TEXT);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);
    CREATE TABLE credential (id TEXT PRIMARY KEY, secret TEXT);
    INSERT INTO project VALUES ('project_main', '/work/main', 0, 0), ('project_other', '/work/other', 0, 0);
    INSERT INTO session VALUES ('legacy_main', 'project_main', '/work/main', 'Context retrieval');
    INSERT INTO session_v2 VALUES ('v2_main', 'project_main', '/work/main', 'Deployment decisions'),
      ('v2_other', 'project_other', '/work/other', 'Unrelated project');
    INSERT INTO credential VALUES ('credential_test', 'synthetic-secret');
  `)
  const legacy = [
    ["legacy_intro", "user", "How should we retrieve context?"],
    ["legacy_reply", "assistant", "Use short excerpts and stable identifiers."],
    ["legacy_question", "user", 'Strip metadata, but keep "quotes".\n\n```sql\nSELECT 1;\n```'],
    ["legacy_match", "assistant", 'A semantic renderer preserves text.\n\nUse "projection-first" queries.'],
    ["legacy_neighbor", "assistant", "Expand only the neighboring messages."],
    ["legacy_end", "user", "That answers the question."],
  ]
  for (const [index, [id, role, text]] of legacy.entries()) {
    database.prepare("INSERT INTO message VALUES (?, ?, ?, ?)").run(id, "legacy_main", index, JSON.stringify({ role }))
    database.prepare("INSERT INTO part VALUES (?, ?, ?, ?, ?)").run(`part_${id}`, id, "legacy_main", index, JSON.stringify({ type: "text", text }))
  }
  const messages = [
    ["v2_user", "v2_main", "user", 10, { text: "What is the deployment decision?" }],
    ["v2_assistant", "v2_main", "assistant", 20, { content: [
      { type: "reasoning", text: "deployment reasoning must not appear" },
      { type: "tool", name: "shell", state: { content: [{ type: "text", text: "deployment tool output must not appear" }] } },
      { type: "text", text: "Use a staged deployment." },
      { type: "text", text: "Keep the rollback ready." },
    ] }],
    ["v2_followup", "v2_main", "user", 30, { text: "Confirmed." }],
    ["v2_event", "v2_main", "event", 40, { text: "deployment event must not appear" }],
    ["v2_unrelated", "v2_other", "user", 1, { text: "Unrelated deployment must not appear." }],
  ]
  for (const [id, session, type, seq, data] of messages) {
    database.prepare("INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, session, type, seq, seq * 1000, JSON.stringify(data))
  }
} finally {
  database.close()
}
