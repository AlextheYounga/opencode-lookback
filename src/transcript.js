const roleHeadings = {
  user: "User",
  assistant: "Assistant",
}

export function isConversationRole(role) {
  return typeof role === "string" && Object.hasOwn(roleHeadings, role)
}

export function renderTranscript(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError("Expected an array of message rows")
  }

  return rows
    .map(({ role, text }, index) => {
      if (!isConversationRole(role) || typeof text !== "string") {
        throw new TypeError(`Invalid message row at index ${index}`)
      }

      return `## ${roleHeadings[role]}\n\n${text}`
    })
    .join("\n\n")
}
