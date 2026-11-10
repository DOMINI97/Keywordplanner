-- SuggestionSnapshot caches provider responses per seed so repeated research
-- does not re-hit external endpoints (rate-limit friendly, zero-cost operation).
CREATE TABLE "SuggestionSnapshot" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "terms" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SuggestionSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SuggestionSnapshot_provider_seed_language_country_key" ON "SuggestionSnapshot"("provider", "seed", "language", "country");
