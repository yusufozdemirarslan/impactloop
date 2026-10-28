-- AlterTable: the single demo account holds every role (D35)
ALTER TABLE "User" ADD COLUMN "allRoles" BOOLEAN NOT NULL DEFAULT false;
