-- H3: same-day removal of a mistaken log. The entry stays, marked with the app date it was removed; every read leaves it out.
ALTER TABLE "Intervention" ADD COLUMN "removedDate" TEXT;
