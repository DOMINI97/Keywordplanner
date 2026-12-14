-- CreateTable
CREATE TABLE "TrendRegion" (
    "id" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "regionName" TEXT NOT NULL,
    "regionCode" TEXT,
    "interestScore" DOUBLE PRECISION NOT NULL,
    "countryCode" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrendRegion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelatedQuery" (
    "id" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "queryType" TEXT NOT NULL DEFAULT 'TOP',
    "score" DOUBLE PRECISION,
    "countryCode" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RelatedQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelatedTopic" (
    "id" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "topicType" TEXT NOT NULL DEFAULT 'TOP',
    "topicId" TEXT,
    "score" DOUBLE PRECISION,
    "countryCode" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RelatedTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrendCollection" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "keyword" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "errorMessage" TEXT,
    "source" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrendCollection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrendRegion_keywordId_countryCode_collectedAt_idx" ON "TrendRegion"("keywordId", "countryCode", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrendRegion_keywordId_regionName_countryCode_key" ON "TrendRegion"("keywordId", "regionName", "countryCode");

-- CreateIndex
CREATE INDEX "RelatedQuery_keywordId_countryCode_collectedAt_idx" ON "RelatedQuery"("keywordId", "countryCode", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RelatedQuery_keywordId_query_queryType_countryCode_key" ON "RelatedQuery"("keywordId", "query", "queryType", "countryCode");

-- CreateIndex
CREATE INDEX "RelatedTopic_keywordId_countryCode_collectedAt_idx" ON "RelatedTopic"("keywordId", "countryCode", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RelatedTopic_keywordId_topic_topicType_countryCode_key" ON "RelatedTopic"("keywordId", "topic", "topicType", "countryCode");

-- CreateIndex
CREATE INDEX "TrendCollection_userId_collectedAt_idx" ON "TrendCollection"("userId", "collectedAt");

-- CreateIndex
CREATE INDEX "TrendCollection_status_collectedAt_idx" ON "TrendCollection"("status", "collectedAt");

-- AddForeignKey
ALTER TABLE "TrendRegion" ADD CONSTRAINT "TrendRegion_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelatedQuery" ADD CONSTRAINT "RelatedQuery_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelatedTopic" ADD CONSTRAINT "RelatedTopic_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrendCollection" ADD CONSTRAINT "TrendCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

