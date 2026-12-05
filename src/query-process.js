import { execFile, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { MAX_CHARS } from "./serialize.js"
import { queryOptions } from "./query-options.js"

const runnerArguments = [
  "--disable-warning=ExperimentalWarning",
  fileURLToPath(new URL("./query-runner.js", import.meta.url)),
]
const maxBuffer = MAX_CHARS * 4 + 1024

function request({ database, sql, ...options }) {
  const { format, maxChars, timeoutMs } = queryOptions(options)
  return { input: JSON.stringify({ database, sql, format, maxChars }), timeoutMs }
}

function deadlineError(timeoutMs) {
  return new Error(`Query exceeded ${timeoutMs} ms; narrow the query or increase --timeout-ms`)
}

export function runQuerySync(options) {
  const { input, timeoutMs } = request(options)
  const result = spawnSync(process.execPath, runnerArguments, {
    input, encoding: "utf8", timeout: timeoutMs, maxBuffer, killSignal: "SIGKILL",
  })
  if (result.error?.code === "ETIMEDOUT") throw deadlineError(timeoutMs)
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `Query process exited with ${result.signal ?? result.status}`)
  }
  return result.stdout
}

// OpenCode may run under Bun or a compiled executable, not the required Node.
// Never import node:sqlite into the host: the child owns authorization and reads.
export function runQuery(options, { signal, nodePath = process.env.OPENCODE_CONTEXT_NODE ?? "node" } = {}) {
  const { input, timeoutMs } = request(options)
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(nodePath, runnerArguments, {
      encoding: "utf8", timeout: timeoutMs, maxBuffer, killSignal: "SIGKILL", signal,
    }, (error, stdout, stderr) => {
      if (signal?.aborted) return reject(signal.reason)
      if (error?.code === "ENOENT") {
        return reject(new Error("Node.js 24.12+ (25.x requires 25.1+) was not found; install Node or set OPENCODE_CONTEXT_NODE"))
      }
      if (error?.killed && error.signal === "SIGKILL") return reject(deadlineError(timeoutMs))
      if (error) return reject(new Error(stderr.trim() || error.message))
      resolve(stdout)
    })
    // Early child exit (missing/unsupported runtime) can close stdin first.
    child.stdin.on("error", () => {})
    child.stdin.end(input)
  })
}
