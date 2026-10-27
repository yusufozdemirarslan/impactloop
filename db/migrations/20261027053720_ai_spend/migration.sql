-- CreateTable
CREATE TABLE "AiSpend" (
    "month" TEXT NOT NULL PRIMARY KEY,
    "usd" REAL NOT NULL DEFAULT 0,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "alerted" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);
