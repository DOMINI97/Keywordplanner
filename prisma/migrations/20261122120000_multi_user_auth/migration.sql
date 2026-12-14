-- DropIndex
DROP INDEX "Keyword_term_language_country_key";

-- DropIndex
DROP INDEX "KeywordCollection_name_key";

-- AlterTable
ALTER TABLE "Keyword" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "KeywordCollection" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "KeywordResearchJob" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "passwordHash" TEXT;

-- CreateIndex
CREATE INDEX "Keyword_userId_updatedAt_idx" ON "Keyword"("userId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Keyword_term_language_country_userId_key" ON "Keyword"("term", "language", "country", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "KeywordCollection_userId_name_key" ON "KeywordCollection"("userId", "name");

-- CreateIndex
CREATE INDEX "KeywordResearchJob_userId_createdAt_idx" ON "KeywordResearchJob"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Keyword" ADD CONSTRAINT "Keyword_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeywordResearchJob" ADD CONSTRAINT "KeywordResearchJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeywordCollection" ADD CONSTRAINT "KeywordCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

