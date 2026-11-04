-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "AppState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "currentDate" TEXT NOT NULL,
    "loadedThrough" TEXT NOT NULL,
    "dataRevision" INTEGER NOT NULL DEFAULT 1,
    "ruleVersion" TEXT NOT NULL,
    "limitToDescriptions" BOOLEAN NOT NULL DEFAULT false,
    "pauseVerdicts" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSpend" (
    "month" TEXT NOT NULL,
    "usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "alerted" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiSpend_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "Unit" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "function" TEXT NOT NULL,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "nominalHeadcount" INTEGER NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quarter" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "short" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "surveyKind" TEXT NOT NULL,
    "firstDay" TEXT NOT NULL,
    "lastDay" TEXT NOT NULL,
    "surveyOpens" TEXT NOT NULL,
    "surveyCloses" TEXT NOT NULL,
    "arrives" TEXT NOT NULL,
    "loaded" BOOLEAN NOT NULL DEFAULT false,
    "loadedAt" TIMESTAMP(3),

    CONSTRAINT "Quarter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamWeek" (
    "teamId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "quarterId" TEXT NOT NULL,
    "headcount" INTEGER NOT NULL,
    "hires" INTEGER NOT NULL,
    "voluntaryLeavers" INTEGER NOT NULL,
    "scheduledHours" DOUBLE PRECISION NOT NULL,
    "absenceHours" DOUBLE PRECISION NOT NULL,
    "paidHours" DOUBLE PRECISION NOT NULL,
    "contactsHandled" INTEGER NOT NULL,
    "csatResponses" INTEGER NOT NULL,
    "csatScore" DOUBLE PRECISION,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TeamWeek_pkey" PRIMARY KEY ("teamId","weekStart")
);

-- CreateTable
CREATE TABLE "TeamQuarter" (
    "teamId" TEXT NOT NULL,
    "quarterId" TEXT NOT NULL,
    "surveyType" TEXT NOT NULL,
    "surveyOpen" TEXT NOT NULL,
    "surveyClose" TEXT NOT NULL,
    "headcount" INTEGER NOT NULL,
    "responses" INTEGER NOT NULL,
    "privacySuppressed" BOOLEAN NOT NULL,
    "q00" DOUBLE PRECISION,
    "q01" DOUBLE PRECISION,
    "q02" DOUBLE PRECISION,
    "q03" DOUBLE PRECISION,
    "q04" DOUBLE PRECISION,
    "q05" DOUBLE PRECISION,
    "q06" DOUBLE PRECISION,
    "q07" DOUBLE PRECISION,
    "q08" DOUBLE PRECISION,
    "q09" DOUBLE PRECISION,
    "q10" DOUBLE PRECISION,
    "q11" DOUBLE PRECISION,
    "q12" DOUBLE PRECISION,
    "q00Sd" DOUBLE PRECISION,
    "q01Sd" DOUBLE PRECISION,
    "q02Sd" DOUBLE PRECISION,
    "q03Sd" DOUBLE PRECISION,
    "q04Sd" DOUBLE PRECISION,
    "q05Sd" DOUBLE PRECISION,
    "q06Sd" DOUBLE PRECISION,
    "q07Sd" DOUBLE PRECISION,
    "q08Sd" DOUBLE PRECISION,
    "q09Sd" DOUBLE PRECISION,
    "q10Sd" DOUBLE PRECISION,
    "q11Sd" DOUBLE PRECISION,
    "q12Sd" DOUBLE PRECISION,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TeamQuarter_pkey" PRIMARY KEY ("teamId","quarterId")
);

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "allRoles" BOOLEAN NOT NULL DEFAULT false,
    "noticeAcceptedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserUnit" (
    "userId" INTEGER NOT NULL,
    "unitId" TEXT NOT NULL,

    CONSTRAINT "UserUnit_pkey" PRIMARY KEY ("userId","unitId")
);

-- CreateTable
CREATE TABLE "ManagerTeam" (
    "userId" INTEGER NOT NULL,
    "teamId" TEXT NOT NULL,

    CONSTRAINT "ManagerTeam_pkey" PRIMARY KEY ("userId","teamId")
);

-- CreateTable
CREATE TABLE "Session" (
    "sid" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("sid")
);

-- CreateTable
CREATE TABLE "MenuOption" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "definitionOfDone" TEXT NOT NULL,
    "focusItem" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" INTEGER,

    CONSTRAINT "MenuOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Intervention" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "otherName" TEXT,
    "playbookCategory" TEXT,
    "focusItem" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "loggedDate" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "checkInWeeks" INTEGER NOT NULL,
    "stoppedDate" TEXT,
    "assessedFocusItem" TEXT NOT NULL,
    "assessedOutcome" TEXT NOT NULL,
    "assessedStartDate" TEXT NOT NULL,
    "loggedById" INTEGER,
    "loggedDuringUse" BOOLEAN NOT NULL DEFAULT false,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Intervention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterventionChange" (
    "id" SERIAL NOT NULL,
    "interventionId" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" INTEGER,
    "kind" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "affectsAssessment" BOOLEAN NOT NULL,

    CONSTRAINT "InterventionChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckIn" (
    "id" SERIAL NOT NULL,
    "interventionId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dueDate" TEXT NOT NULL,
    "recordedDate" TEXT,
    "response" TEXT,
    "recordedById" INTEGER,

    CONSTRAINT "CheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentQuery" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "conversationId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answerType" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "model" TEXT,
    "toolsCalled" TEXT NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "fromCache" BOOLEAN NOT NULL DEFAULT false,
    "checkStatus" TEXT NOT NULL,
    "checkNotes" TEXT,
    "retracted" BOOLEAN NOT NULL DEFAULT false,
    "correctedExplanation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnswerFeedback" (
    "id" SERIAL NOT NULL,
    "queryId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "rating" TEXT,
    "flagReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" SERIAL NOT NULL,
    "queryId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "reviewerId" INTEGER,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "ReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "link" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Risk" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "harmed" TEXT NOT NULL,
    "likelihood" TEXT NOT NULL,
    "harm" TEXT NOT NULL,
    "signal" TEXT NOT NULL,
    "correction" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "lastTest" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reviewDate" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" INTEGER,

    CONSTRAINT "Risk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaybookWithdrawal" (
    "id" SERIAL NOT NULL,
    "type" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "withdrawnById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaybookWithdrawal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadershipSummary" (
    "id" SERIAL NOT NULL,
    "quarterId" TEXT NOT NULL,
    "unitIds" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "facts" TEXT NOT NULL,
    "wording" TEXT NOT NULL,
    "requestedById" INTEGER NOT NULL,
    "approvedById" INTEGER,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadershipSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GallupItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "foundation" BOOLEAN NOT NULL,
    "wording" TEXT NOT NULL,
    "discussion" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "GallupItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceDoc" (
    "key" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceDoc_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "LibraryEntry" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" INTEGER,

    CONSTRAINT "LibraryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestReport" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataLoad" (
    "id" SERIAL NOT NULL,
    "quarterId" TEXT,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "checks" TEXT NOT NULL,
    "errors" TEXT,
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataLoad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Unit_name_key" ON "Unit"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");

-- CreateIndex
CREATE INDEX "Department_unitId_idx" ON "Department"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "Team_name_key" ON "Team"("name");

-- CreateIndex
CREATE INDEX "Team_unitId_idx" ON "Team"("unitId");

-- CreateIndex
CREATE INDEX "Team_departmentId_idx" ON "Team"("departmentId");

-- CreateIndex
CREATE INDEX "TeamWeek_teamId_quarterId_idx" ON "TeamWeek"("teamId", "quarterId");

-- CreateIndex
CREATE INDEX "TeamWeek_weekStart_idx" ON "TeamWeek"("weekStart");

-- CreateIndex
CREATE INDEX "TeamQuarter_quarterId_idx" ON "TeamQuarter"("quarterId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "UserUnit_unitId_idx" ON "UserUnit"("unitId");

-- CreateIndex
CREATE INDEX "ManagerTeam_teamId_idx" ON "ManagerTeam"("teamId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MenuOption_type_key" ON "MenuOption"("type");

-- CreateIndex
CREATE INDEX "Intervention_teamId_startDate_idx" ON "Intervention"("teamId", "startDate");

-- CreateIndex
CREATE INDEX "Intervention_startDate_idx" ON "Intervention"("startDate");

-- CreateIndex
CREATE INDEX "InterventionChange_interventionId_idx" ON "InterventionChange"("interventionId");

-- CreateIndex
CREATE INDEX "CheckIn_dueDate_idx" ON "CheckIn"("dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "CheckIn_interventionId_number_key" ON "CheckIn"("interventionId", "number");

-- CreateIndex
CREATE INDEX "AgentQuery_cacheKey_idx" ON "AgentQuery"("cacheKey");

-- CreateIndex
CREATE INDEX "AgentQuery_userId_createdAt_idx" ON "AgentQuery"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AnswerFeedback_queryId_userId_key" ON "AnswerFeedback"("queryId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItem_queryId_key" ON "ReviewItem"("queryId");

-- CreateIndex
CREATE INDEX "ReviewItem_status_idx" ON "ReviewItem"("status");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlaybookWithdrawal_type_function_key" ON "PlaybookWithdrawal"("type", "function");

-- CreateIndex
CREATE INDEX "LeadershipSummary_status_idx" ON "LeadershipSummary"("status");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamWeek" ADD CONSTRAINT "TeamWeek_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamQuarter" ADD CONSTRAINT "TeamQuarter_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamQuarter" ADD CONSTRAINT "TeamQuarter_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserUnit" ADD CONSTRAINT "UserUnit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserUnit" ADD CONSTRAINT "UserUnit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTeam" ADD CONSTRAINT "ManagerTeam_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTeam" ADD CONSTRAINT "ManagerTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Intervention" ADD CONSTRAINT "Intervention_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionChange" ADD CONSTRAINT "InterventionChange_interventionId_fkey" FOREIGN KEY ("interventionId") REFERENCES "Intervention"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckIn" ADD CONSTRAINT "CheckIn_interventionId_fkey" FOREIGN KEY ("interventionId") REFERENCES "Intervention"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentQuery" ADD CONSTRAINT "AgentQuery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerFeedback" ADD CONSTRAINT "AnswerFeedback_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "AgentQuery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnswerFeedback" ADD CONSTRAINT "AnswerFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewItem" ADD CONSTRAINT "ReviewItem_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "AgentQuery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadershipSummary" ADD CONSTRAINT "LeadershipSummary_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

