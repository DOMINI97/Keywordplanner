-- Keywords differing only in letter case are the same research term.
-- Remove newer case-variant duplicates first (cascades to metrics, projects, serp, trends),
-- then store every term in lowercase so the unique index can de-duplicate research.
DELETE FROM "Keyword" AS newer
USING "Keyword" AS older
WHERE LOWER(newer."term") = LOWER(older."term")
  AND newer."language" = older."language"
  AND newer."country" = older."country"
  AND newer."id" <> older."id"
  AND (newer."createdAt" > older."createdAt"
    OR (newer."createdAt" = older."createdAt" AND newer."id" > older."id"));

UPDATE "Keyword" SET "term" = LOWER("term");
