-- Phase 2 workspace: keyword tagging on project keyword links.
-- `notes` already exists; tags are stored normalized (lowercase, trimmed).
ALTER TABLE "ProjectKeyword" ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- GIN index supports future tag membership filters (tags @> ARRAY['x']).
CREATE INDEX "ProjectKeyword_tags_idx" ON "ProjectKeyword" USING GIN ("tags");
