-- E4: each intervention's result as it stood just before a quarter add, kept as history. Additive: a new table only.
-- CreateTable
CREATE TABLE "ResultSnapshot" (
    "id" SERIAL NOT NULL,
    "interventionId" TEXT NOT NULL,
    "quarterId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "stateLabel" TEXT NOT NULL,
    "label" TEXT,
    "tier" INTEGER NOT NULL,
    "confidence" TEXT,
    "reasons" JSONB NOT NULL,
    "completion" TEXT NOT NULL,
    "isFinal" BOOLEAN NOT NULL,
    "ruleVersion" TEXT NOT NULL,

    CONSTRAINT "ResultSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResultSnapshot_interventionId_quarterId_key" ON "ResultSnapshot"("interventionId", "quarterId");
