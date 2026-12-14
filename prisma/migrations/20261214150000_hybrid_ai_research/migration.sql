-- Hybrid AI keyword research: per-user AI preferences and immutable research
-- provenance. Existing keyword/metric/SERP/Trends tables remain the source of
-- truth for reusable data, so this migration is purely additive.
CREATE TABLE "AiPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'auto',
    "provider" TEXT,
    "ollamaModel" TEXT,
    "geminiModel" TEXT,
    "fallback" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiPreference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ResearchRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "aiProvider" TEXT,
    "aiModel" TEXT,
    "aiFallback" BOOLEAN NOT NULL DEFAULT false,
    "dataSources" JSONB,
    "result" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiPreference_userId_key" ON "AiPreference"("userId");
CREATE INDEX "ResearchRun_userId_createdAt_idx" ON "ResearchRun"("userId", "createdAt");
CREATE INDEX "ResearchRun_term_country_language_idx" ON "ResearchRun"("term", "country", "language");

ALTER TABLE "AiPreference"
    ADD CONSTRAINT "AiPreference_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ResearchRun"
    ADD CONSTRAINT "ResearchRun_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Match the Week 8 security posture: the application role gets full access,
-- every other role gets zero rows.
DO $$
DECLARE
  table_name text;
BEGIN
  FOR table_name IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('AiPreference', 'ResearchRun')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS keywordlab_app_access ON public.%I', table_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY keywordlab_app_access ON public.%I FOR ALL TO keywordlab USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END $$;
