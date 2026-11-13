// Shared API response helpers.
//
// Validation messages thrown by our own modules are user-facing on purpose;
// anything else (Prisma internals, unexpected errors) is masked so database
// internals never reach the client.

const EXPECTED_PREFIXES = [
  "Enter", "Choose", "Provide", "Select", "Collection names", "No valid URLs",
  "Import at most", "No stored keywords match", "Keyword not found",
  "Unknown job type", "No matching stored keywords", "Collection not found",
  "None of the selected", "No provider returned", "Paste ranking",
  "No external SERP provider", "Import at most", "at most",
];

const LEAK_PATTERNS = ["Prisma", "prisma:", "Invalid `", "error: ", "at Object", "at async", "Unexpected end of JSON input", "Unexpected token"];

export function isExpectedValidationMessage(message) {
  return EXPECTED_PREFIXES.some((prefix) => message.startsWith(prefix));
}

export function safeErrorMessage(error, fallback = "Request failed. Check the server logs for details.") {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) return fallback;
  if (LEAK_PATTERNS.some((pattern) => message.includes(pattern))) return fallback;
  return message;
}

// Routes use the established convention: messages starting with known
// validation prefixes are 400, database/internals are 503.
export function errorStatus(message) {
  return isExpectedValidationMessage(message) ? 400 : 503;
}

export function errorResponse(error, fallback) {
  const message = safeErrorMessage(error, fallback);
  return { message, status: errorStatus(message) };
}
