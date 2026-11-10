-- Cache entries must be scoped to the expansion modes they were fetched with,
-- otherwise an alphabet-expansion run can be served stale related-only results.
-- Suggestion snapshots are a cache, so clearing them is safe.
DROP INDEX "SuggestionSnapshot_provider_seed_language_country_key";
ALTER TABLE "SuggestionSnapshot" ADD COLUMN "modes" TEXT NOT NULL DEFAULT '';
DELETE FROM "SuggestionSnapshot";
CREATE UNIQUE INDEX "SuggestionSnapshot_provider_seed_language_country_modes_key" ON "SuggestionSnapshot"("provider", "seed", "language", "country", "modes");
