// Shared, dependency-light helpers for AI responses.
//
// Providers are asked for JSON, but models occasionally wrap it in prose or a
// Markdown fence. We extract the first complete JSON value, then validate it
// with a caller-supplied Zod schema before anything touches the database.

export function extractJson(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Direct JSON first (the normal case).
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to fence/prose extraction.
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // Keep looking.
    }
  }

  const startCandidates = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0);
  if (startCandidates.length === 0) return null;
  const start = Math.min(...startCandidates);
  const open = trimmed[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === open) depth += 1;
    if (char === close) {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function validateWithSchema(schema, value) {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issues = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`);
  return { ok: false, error: `Invalid structured response (${issues.join("; ")}).` };
}

export function parseAndValidateJson(text, schema) {
  const json = extractJson(text);
  if (json === null) return { ok: false, error: "The AI response was not valid JSON." };
  return validateWithSchema(schema, json);
}

// Removes undefined values so a payload is safe to persist as Prisma JSON.
export function toPlainJson(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}
