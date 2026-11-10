-- H4: a stop keeps the check-ins it removed on its change row, so a stop saved today can be undone. Additive: a nullable column.
ALTER TABLE "InterventionChange" ADD COLUMN "removedCheckIns" JSONB;
