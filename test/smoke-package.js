import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { fixturePath } from "./support/synthetic-fixture.js"
import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/service"

const root = fileURLToPath(new URL("../", import.meta.url))
const directory = mkdtempSync(join(tmpdir(), "context-package-smoke-"))
const project = join(directory, "project")
mkdirSync(project)
const npm = process.platform === "win32" ? "npm.cmd" : "npm"
const run = (command, args, options = {}) => execFileSync(command, args, {
  encoding: "utf8", timeout: 120000, ...options,
})

try {
  const [{ filename }] = JSON.parse(run(npm, ["pack", "--json", "--pack-destination", directory], { cwd: root }))
  run(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund", join(directory, filename)], { cwd: project })
  const installed = join(project, "node_modules", "opencode-lookback")
  const cliOutput = run(join(project, "node_modules", ".bin", process.platform === "win32" ? "opencode-lookback.cmd" : "opencode-lookback"), [
    "db", "SELECT 42 AS value",
    "--database", fixturePath, "--format", "json",
  ])
  assert.deepEqual(JSON.parse(cliOutput), [{ value: 42 }])

  // Resolve package exports from the installation, not this workspace.
  const probe = `
    import assert from "node:assert/strict"
    import { executeReadQuery } from "opencode-lookback"
    import plugin from "opencode-lookback/server"
    const database = process.env.SYNTHETIC_DB
    assert.deepEqual(executeReadQuery(database, "SELECT 42 AS value").rows, [[42]])
    const tools = new Map()
    const skills = new Map()
    await plugin.setup({
      options: { database, nodePath: process.execPath },
      tool: { transform: async edit => edit({ add: tool => tools.set(tool.name, tool) }) },
      skill: { transform: async edit => edit({ add: skill => skills.set(skill.id, skill) }) },
      permission: { assert: async () => {} },
    })
    const { content } = await tools.get("context_query").execute(
      { sql: "SELECT 42 AS value", format: "json" }, { signal: new AbortController().signal })
    assert.deepEqual(JSON.parse(content), [{ value: 42 }])
    const schema = await tools.get("context_schema").execute({}, { signal: new AbortController().signal })
    assert.match(schema.content, /session_message/)
    const skill = skills.get("opencode-lookback")
    assert.match(skill.content, /context_query/)
    assert.ok(skill.content.includes("FROM session_message m JOIN session_v2 s"))
    assert.ok(skill.content.includes("row_number() OVER"))
    assert.ok(skill.content.includes("FROM part p JOIN message m"))
    assert.ok(!skill.content.includes("references/"))
    console.log("Installed package: root API, CLI, plugin tools, self-contained skill and recipes passed")
  `
  writeFileSync(join(project, "probe.mjs"), probe)
  console.log(run(process.execPath, ["probe.mjs"], {
    cwd: project, env: { ...process.env, SYNTHETIC_DB: fixturePath },
  }).trim())

  if (process.argv.includes("--opencode")) {
    writeFileSync(join(project, "opencode.json"), JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      plugins: [{ package: installed, options: { database: fixturePath, nodePath: process.execPath } }],
    }))
    const env = {
      ...process.env,
      XDG_CONFIG_HOME: join(directory, "config"),
      XDG_DATA_HOME: join(directory, "data"),
      XDG_STATE_HOME: join(directory, "state"),
      XDG_CACHE_HOME: join(directory, "cache"),
    }
    // Keep the private server alive: plugin loading continues after the first
    // API response. A single `api --standalone` request exits too soon.
    const file = join(env.XDG_STATE_HOME, "opencode", "service.json")
    try {
      const endpoint = await Service.ensure({
        file, env,
        command: [process.env.OPENCODE_CONTEXT_TEST_OPENCODE ?? "opencode", "serve", "--service", "--port", "0"],
      })
      const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
      const location = { directory: project }
      let loaded
      for (let attempt = 0; attempt < 100; attempt++) {
        const plugins = await client.plugin.list({ location })
        loaded = plugins.data.find((entry) => entry.id === "opencode-lookback")
        if (loaded) break
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      assert.ok(loaded, "the installed server export must load in OpenCode")
      assert.equal(loaded.state.status, "active", JSON.stringify(loaded))
      assert.equal(loaded.features.server, true)
      const skills = await client.skill.list({ location })
      assert.ok(skills.data.some((skill) => skill.id === "opencode-lookback"))
      console.log(`OpenCode private server: ${loaded.id} active; bundled skill registered`)
    } finally {
      await Service.stop({ file })
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true })
}
