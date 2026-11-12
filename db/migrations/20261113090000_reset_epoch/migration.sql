-- The action epoch the last reset moved to, so a Loopy card saved before it reads as removed by the reset, never as saved.
ALTER TABLE "AppState" ADD COLUMN "resetEpoch" INTEGER NOT NULL DEFAULT 0;
