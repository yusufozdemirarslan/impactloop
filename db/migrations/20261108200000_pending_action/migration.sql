-- Pending actions (contract section A): a change Loopy offered, kept on the server until a Confirm click runs it.
-- CreateTable
CREATE TABLE "PendingAction" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "sessionHash" TEXT NOT NULL,
    "activeRole" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "conversationId" TEXT,
    "agentQueryId" INTEGER,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "targetTeams" JSONB NOT NULL,
    "payload" JSONB NOT NULL,
    "preview" JSONB NOT NULL,
    "gate" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "result" JSONB,
    "undo" JSONB,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "PendingAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PendingAction_sessionHash_status_idx" ON "PendingAction"("sessionHash", "status");

-- CreateIndex
CREATE INDEX "PendingAction_expiresAt_idx" ON "PendingAction"("expiresAt");

