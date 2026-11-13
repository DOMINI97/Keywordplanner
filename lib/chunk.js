// Server APIs cap bulk term lists at 50 (MAX_METRICS_TERMS). Client pages
// chunk their term groups so large datasets never exceed the server limit.
export const CLIENT_BATCH_SIZE = 50;

export function chunkTerms(terms, size = CLIENT_BATCH_SIZE) {
  const clean = Array.isArray(terms) ? terms : [];
  const chunks = [];
  for (let index = 0; index < clean.length; index += size) {
    chunks.push(clean.slice(index, index + size));
  }
  return chunks;
}
