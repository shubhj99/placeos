-- CreateTable
CREATE TABLE "Institution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "day0" DATETIME NOT NULL,
    "day3" DATETIME NOT NULL,
    "ledgerHead" TEXT NOT NULL DEFAULT '',
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "policy" TEXT NOT NULL DEFAULT 'ONE_STUDENT_ONE_OFFER'
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "studentId" TEXT,
    "passwordHash" TEXT,
    "totpKey" TEXT,
    "totpLastStep" INTEGER,
    CONSTRAINT "User_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Session" (
    "hash" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jobId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MagicLink" (
    "hash" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "consumedAt" DATETIME
);

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "background" TEXT NOT NULL,
    "ppoAccepted" BOOLEAN NOT NULL DEFAULT false,
    "ppoException" BOOLEAN NOT NULL DEFAULT false,
    "dreamUsed" BOOLEAN NOT NULL DEFAULT false,
    "placed" BOOLEAN NOT NULL DEFAULT false,
    "placementTier" INTEGER
);

-- CreateTable
CREATE TABLE "VerifiedClaim" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "evidenceUrl" TEXT NOT NULL,
    "facts" JSONB NOT NULL,
    "decidedAt" DATETIME,
    CONSTRAINT "VerifiedClaim_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Readiness" (
    "studentId" TEXT NOT NULL PRIMARY KEY,
    "caseScore" INTEGER NOT NULL,
    "quantScore" INTEGER NOT NULL,
    "proofScore" INTEGER NOT NULL,
    "mockScore" INTEGER NOT NULL,
    "mentor" TEXT,
    CONSTRAINT "Readiness_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Cluster" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "closesAt" DATETIME NOT NULL,
    "clearedAt" DATETIME,
    "result" JSONB
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "recruiterId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "benchmarks" JSONB NOT NULL,
    "cutoffs" JSONB NOT NULL,
    "capacity" INTEGER NOT NULL,
    "tier" INTEGER NOT NULL DEFAULT 1,
    "dream" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Job_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Job_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Application" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'APPLIED',
    "diagnostic" JSONB,
    "interviewRank" INTEGER,
    "compensationSnapshot" JSONB,
    CONSTRAINT "Application_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Application_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Recusal" (
    "opsId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,

    PRIMARY KEY ("opsId", "studentId")
);

-- CreateTable
CREATE TABLE "Shortlist" (
    "jobId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "entries" JSONB NOT NULL,
    "diff" JSONB NOT NULL,
    "eventHash" TEXT NOT NULL,
    "signature" TEXT NOT NULL,

    PRIMARY KEY ("jobId", "version"),
    CONSTRAINT "Shortlist_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InterviewSlot" (
    "applicationId" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "panel" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "startsAt" DATETIME NOT NULL,
    "endsAt" DATETIME NOT NULL,
    CONSTRAINT "InterviewSlot_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Preference" (
    "clusterId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "jobIds" JSONB NOT NULL,

    PRIMARY KEY ("clusterId", "studentId"),
    CONSTRAINT "Preference_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Compensation" (
    "jobId" TEXT NOT NULL PRIMARY KEY,
    "currency" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "locationType" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "functionRole" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "fixedYearly" INTEGER NOT NULL,
    "oneTime" INTEGER NOT NULL,
    "esopGrant" INTEGER NOT NULL,
    "yearOneVested" INTEGER NOT NULL,
    "vestingAssumed" BOOLEAN NOT NULL,
    "variableMax" INTEGER NOT NULL,
    "yearOneBenefits" INTEGER NOT NULL,
    "beyondYearOne" INTEGER NOT NULL,
    CONSTRAINT "Compensation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OptOut" (
    "studentId" TEXT NOT NULL PRIMARY KEY,
    "requestedAt" DATETIME NOT NULL,
    "releasesAt" DATETIME NOT NULL,
    "reason" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    CONSTRAINT "OptOut_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CoercionReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Passport" (
    "studentId" TEXT NOT NULL PRIMARY KEY,
    "publicId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "signature" TEXT NOT NULL,
    "issuedAt" DATETIME NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Passport_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Ledger" (
    "institutionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'NORMAL',
    "objectId" TEXT NOT NULL,
    "at" DATETIME NOT NULL,
    "payload" JSONB NOT NULL,
    "previousHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "signature" TEXT NOT NULL,

    PRIMARY KEY ("institutionId", "sequence"),
    CONSTRAINT "Ledger_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PanelWindow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "panel" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "start" DATETIME NOT NULL,
    "end" DATETIME NOT NULL,
    CONSTRAINT "PanelWindow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RecruiterCRMRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "cutoffs" JSONB NOT NULL,
    "applications" INTEGER NOT NULL,
    "shortlisted" INTEGER NOT NULL,
    "offered" INTEGER NOT NULL,
    "accepted" INTEGER NOT NULL,
    "joinedAtSixMonths" INTEGER NOT NULL,
    "alumniChampion" TEXT NOT NULL,
    "interviewDebrief" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Referral" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "institutionId" TEXT NOT NULL,
    "passportId" TEXT NOT NULL,
    "requester" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "User_institutionId_role_idx" ON "User"("institutionId", "role");

-- CreateIndex
CREATE INDEX "Student_institutionId_idx" ON "Student"("institutionId");

-- CreateIndex
CREATE INDEX "VerifiedClaim_studentId_status_idx" ON "VerifiedClaim"("studentId", "status");

-- CreateIndex
CREATE INDEX "Cluster_institutionId_idx" ON "Cluster"("institutionId");

-- CreateIndex
CREATE INDEX "Job_institutionId_recruiterId_idx" ON "Job"("institutionId", "recruiterId");

-- CreateIndex
CREATE INDEX "Job_clusterId_idx" ON "Job"("clusterId");

-- CreateIndex
CREATE INDEX "Application_studentId_state_idx" ON "Application"("studentId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Application_jobId_studentId_key" ON "Application"("jobId", "studentId");

-- CreateIndex
CREATE INDEX "InterviewSlot_panel_startsAt_idx" ON "InterviewSlot"("panel", "startsAt");

-- CreateIndex
CREATE INDEX "CoercionReport_institutionId_idx" ON "CoercionReport"("institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "Passport_publicId_key" ON "Passport"("publicId");

-- CreateIndex
CREATE INDEX "PanelWindow_jobId_idx" ON "PanelWindow"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "RecruiterCRMRecord_institutionId_company_year_key" ON "RecruiterCRMRecord"("institutionId", "company", "year");

-- CreateIndex
CREATE INDEX "Referral_institutionId_state_idx" ON "Referral"("institutionId", "state");
