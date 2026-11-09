-- Moves inside every reset and quarter add, so work begun before one can tell it no longer applies.
ALTER TABLE "AppState" ADD COLUMN "actionEpoch" INTEGER NOT NULL DEFAULT 0;
