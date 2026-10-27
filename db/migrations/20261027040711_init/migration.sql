-- CreateTable
CREATE TABLE "AppState" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "currentDate" TEXT NOT NULL,
    "loadedThrough" TEXT NOT NULL,
    "dataRevision" INTEGER NOT NULL DEFAULT 1,
    "ruleVersion" TEXT NOT NULL,
    "limitToDescriptions" BOOLEAN NOT NULL DEFAULT false,
    "pauseVerdicts" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Unit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    CONSTRAINT "Department_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "nominalHeadcount" INTEGER NOT NULL,
    CONSTRAINT "Team_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Team_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Quarter" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "loadedAt" DATETIME
);

-- CreateTable
CREATE TABLE "TeamWeek" (
    "teamId" TEXT NOT NULL,
    "weekStart" TEXT NOT NULL,
    "quarterId" TEXT NOT NULL,
    "headcount" INTEGER NOT NULL,
    "hires" INTEGER NOT NULL,
    "voluntaryLeavers" INTEGER NOT NULL,
    "scheduledHours" REAL NOT NULL,
    "absenceHours" REAL NOT NULL,
    "paidHours" REAL NOT NULL,
    "contactsHandled" INTEGER NOT NULL,
    "csatResponses" INTEGER NOT NULL,
    "csatScore" REAL,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY ("teamId", "weekStart"),
    CONSTRAINT "TeamWeek_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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
    "q00" REAL,
    "q01" REAL,
    "q02" REAL,
    "q03" REAL,
    "q04" REAL,
    "q05" REAL,
    "q06" REAL,
    "q07" REAL,
    "q08" REAL,
    "q09" REAL,
    "q10" REAL,
    "q11" REAL,
    "q12" REAL,
    "q00Sd" REAL,
    "q01Sd" REAL,
    "q02Sd" REAL,
    "q03Sd" REAL,
    "q04Sd" REAL,
    "q05Sd" REAL,
    "q06Sd" REAL,
    "q07Sd" REAL,
    "q08Sd" REAL,
    "q09Sd" REAL,
    "q10Sd" REAL,
    "q11Sd" REAL,
    "q12Sd" REAL,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,

    PRIMARY KEY ("teamId", "quarterId"),
    CONSTRAINT "TeamQuarter_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TeamQuarter_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "noticeAcceptedAt" DATETIME,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "UserUnit" (
    "userId" INTEGER NOT NULL,
    "unitId" TEXT NOT NULL,

    PRIMARY KEY ("userId", "unitId"),
    CONSTRAINT "UserUnit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserUnit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ManagerTeam" (
    "userId" INTEGER NOT NULL,
    "teamId" TEXT NOT NULL,

    PRIMARY KEY ("userId", "teamId"),
    CONSTRAINT "ManagerTeam_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ManagerTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Session" (
    "sid" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MenuOption" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "definitionOfDone" TEXT NOT NULL,
    "focusItem" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    "updatedById" INTEGER
);

-- CreateTable
CREATE TABLE "Intervention" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Intervention_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InterventionChange" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "interventionId" TEXT NOT NULL,
    "changedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" INTEGER,
    "kind" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "affectsAssessment" BOOLEAN NOT NULL,
    CONSTRAINT "InterventionChange_interventionId_fkey" FOREIGN KEY ("interventionId") REFERENCES "Intervention" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CheckIn" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "interventionId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "dueDate" TEXT NOT NULL,
    "recordedDate" TEXT,
    "response" TEXT,
    "recordedById" INTEGER,
    CONSTRAINT "CheckIn_interventionId_fkey" FOREIGN KEY ("interventionId") REFERENCES "Intervention" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AgentQuery" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AgentQuery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AnswerFeedback" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "queryId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "rating" TEXT,
    "flagReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnswerFeedback_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "AgentQuery" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AnswerFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "queryId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Open',
    "reviewerId" INTEGER,
    "reviewNote" TEXT,
    "reviewedAt" DATETIME,
    CONSTRAINT "ReviewItem_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "AgentQuery" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "link" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" DATETIME,
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Risk" (
    "id" TEXT NOT NULL PRIMARY KEY,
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
    "updatedAt" DATETIME NOT NULL,
    "updatedById" INTEGER
);

-- CreateTable
CREATE TABLE "PlaybookWithdrawal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "type" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "withdrawnById" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "LeadershipSummary" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "quarterId" TEXT NOT NULL,
    "unitIds" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "facts" TEXT NOT NULL,
    "wording" TEXT NOT NULL,
    "requestedById" INTEGER NOT NULL,
    "approvedById" INTEGER,
    "approvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LeadershipSummary_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GallupItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "foundation" BOOLEAN NOT NULL,
    "wording" TEXT NOT NULL,
    "discussion" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "ReferenceDoc" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "content" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LibraryEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    "updatedById" INTEGER
);

-- CreateTable
CREATE TABLE "TestReport" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kind" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DataLoad" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "quarterId" TEXT,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "checks" TEXT NOT NULL,
    "errors" TEXT,
    "userId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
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
