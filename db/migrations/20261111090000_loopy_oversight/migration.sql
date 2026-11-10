-- S8: I5's pause switch for Loopy's actions, and I4's mark that a reviewer noted a card's signal. Additive: a column with a
-- default and a nullable column.
ALTER TABLE "AppState" ADD COLUMN "pauseActions" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PendingAction" ADD COLUMN "notedAt" TIMESTAMP(3);
