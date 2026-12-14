-- Free guest trial: anonymous keywords are scoped to a hashed client IP until
-- the visitor creates an account, at which point they are claimed.
ALTER TABLE "Keyword" ADD COLUMN     "guestIpHash" TEXT;

CREATE INDEX "Keyword_guestIpHash_updatedAt_idx" ON "Keyword"("guestIpHash", "updatedAt");

CREATE UNIQUE INDEX "Keyword_term_language_country_guestIpHash_key" ON "Keyword"("term", "language", "country", "guestIpHash");
