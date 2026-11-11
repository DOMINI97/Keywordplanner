-- CreateTable
CREATE TABLE "ProviderCache" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KeywordCollection" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KeywordCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionKeyword" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollectionKeyword_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProviderCache_key_key" ON "ProviderCache"("key");

-- CreateIndex
CREATE INDEX "ProviderCache_expiresAt_idx" ON "ProviderCache"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "KeywordCollection_name_key" ON "KeywordCollection"("name");

-- CreateIndex
CREATE INDEX "CollectionKeyword_keywordId_idx" ON "CollectionKeyword"("keywordId");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionKeyword_collectionId_keywordId_key" ON "CollectionKeyword"("collectionId", "keywordId");

-- CreateIndex
CREATE INDEX "ApiUsage_createdAt_idx" ON "ApiUsage"("createdAt");

-- CreateIndex
CREATE INDEX "Keyword_updatedAt_idx" ON "Keyword"("updatedAt");

-- CreateIndex
CREATE INDEX "KeywordMetric_keywordId_metricKind_idx" ON "KeywordMetric"("keywordId", "metricKind");

-- CreateIndex
CREATE INDEX "KeywordMetric_source_capturedAt_idx" ON "KeywordMetric"("source", "capturedAt");

-- CreateIndex
CREATE INDEX "KeywordResearchJob_status_createdAt_idx" ON "KeywordResearchJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "KeywordResearchJob_query_idx" ON "KeywordResearchJob"("query");

-- CreateIndex
CREATE INDEX "KeywordTrend_keywordId_period_idx" ON "KeywordTrend"("keywordId", "period");

-- CreateIndex
CREATE INDEX "ProjectKeyword_keywordId_idx" ON "ProjectKeyword"("keywordId");

-- CreateIndex
CREATE INDEX "SerpResult_keywordId_capturedAt_idx" ON "SerpResult"("keywordId", "capturedAt");

-- AddForeignKey
ALTER TABLE "CollectionKeyword" ADD CONSTRAINT "CollectionKeyword_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "KeywordCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionKeyword" ADD CONSTRAINT "CollectionKeyword_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;
