import { isConversationRole, renderTranscript } from "./transcript.js"

export const DEFAULT_MAX_CHARS = 12000
export const MAX_CHARS = 100000
export const OUTPUT_FORMATS = Object.freeze(["auto", "compact", "json", "markdown"])

export function serializeResult({ columns, rows }, options = {}) {
  const format = options.format ?? "auto"
  const budget = (options.maxChars ?? DEFAULT_MAX_CHARS) - 1 // CLI newline
  const render = createRenderer(columns, format)

  const selected = []
  let clippedCells = []
  let more = false

  for (const row of rows) {
    selected.push(row)
    if (render(selected, clippedCells.length ? metadata(false, selected.length, clippedCells) : undefined).length > budget) {
      selected.pop()
      if (selected.length === 0) {
        const clipped = clipFirstRow(row, render, budget)
        if (clipped) {
          selected.push(clipped.row)
          clippedCells = clipped.clippedCells
          continue
        }
      }
      more = true
      break
    }
  }

  while (more && selected.length && render(selected, metadata(true, selected.length, clippedCells)).length > budget) {
    if (selected.length === 1) {
      const clipped = clipFirstRow(selected[0], render, budget)
      if (clipped) {
        selected[0] = clipped.row
        clippedCells = clipped.clippedCells
        break
      }
    }
    selected.pop()
  }
  if (selected.length === 0) clippedCells = []
  const truncation = more || clippedCells.length
    ? metadata(more, selected.length, clippedCells)
    : undefined
  const output = render(selected, truncation)
  if (output.length > budget) throw new Error("Output budget is too small for columns and truncation metadata")
  if (more && selected.length === 0) {
    throw new Error("No row fits the response budget; select fewer columns, shorten values with substr(), or increase --max-chars")
  }
  return output
}

function clipFirstRow(row, render, budget) {
  let lower = 1
  let upper = Math.min(budget, Math.max(0, ...row.map((value) => typeof value === "string" ? value.length : 0)))
  let best
  while (lower <= upper) {
    const limit = Math.floor((lower + upper) / 2)
    const clipped = []
    const values = row.map((value, index) => {
      if (typeof value !== "string" || value.length <= limit) return value
      clipped.push([0, index])
      let end = limit - 1
      const last = value.charCodeAt(end - 1)
      if (last >= 0xd800 && last <= 0xdbff) end -= 1
      return `${value.slice(0, end)}…`
    })
    const fits = [false, true].every((more) => render([values], metadata(more, 1, clipped)).length <= budget)
    if (fits) {
      best = { row: values, clippedCells: clipped }
      lower = limit + 1
    } else {
      upper = limit - 1
    }
  }
  return best
}

function metadata(more, count, clippedCells) {
  return {
    rowsOmitted: more ? 1 : 0,
    rowsOmittedIsLowerBound: more,
    valuesClipped: clippedCells.length,
    clippedCells,
    nextOffset: count,
  }
}

function createRenderer(columns, format) {
  if (!OUTPUT_FORMATS.includes(format)) {
    throw new Error(`Unsupported output format: ${format}`)
  }
  if (format === "markdown" && (columns.length !== 2 || columns[0] !== "role" || columns[1] !== "text")) {
    throw new Error("Markdown output requires exactly two columns named role and text")
  }

  const textIndex = columns.indexOf("text")
  const roleIndex = columns.indexOf("role")
  const conversationColumns = textIndex !== -1 && new Set(columns).size === columns.length
  const detailColumns = columns.map((name, index) => ({ name, index }))
    .filter(({ index }) => index !== textIndex && index !== roleIndex)

  return (rows, truncated) => {
    let text
    if (format === "auto" && conversationColumns && rows.every((row) =>
      typeof row[textIndex] === "string" && (roleIndex === -1 || isConversationRole(row[roleIndex])))) {
      text = rows.map((row) => {
        const body = roleIndex === -1 ? row[textIndex]
          : renderTranscript([{ role: row[roleIndex], text: row[textIndex] }])
        const details = detailColumns.map(({ name, index }) => `${name}: ${JSON.stringify(row[index], jsonReplacer)}`)
        return details.length ? `${details.join("\n")}\n\n${body}` : body
      }).join("\n\n---\n\n")
    } else if (format === "markdown") {
      text = renderTranscript(rows.map(([role, text]) => ({ role, text })))
    }
    if (text !== undefined) {
      return truncated ? `${text}\n\n[truncated ${JSON.stringify(truncated)}]` : text
    }
    if (format === "json") {
      const objects = rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index]])))
      return JSON.stringify(truncated ? { rows: objects, truncated } : objects, jsonReplacer, 2)
    }
    return JSON.stringify(truncated ? { columns, rows, truncated } : { columns, rows }, jsonReplacer)
  }
}

function jsonReplacer(_key, value) {
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value) : value.toString()
  }
  if (value instanceof Uint8Array) return Buffer.from(value).toString("base64")
  return value
}
