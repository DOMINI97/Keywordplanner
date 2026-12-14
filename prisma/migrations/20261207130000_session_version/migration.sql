-- Add a session version so a user's outstanding tokens can be invalidated.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
