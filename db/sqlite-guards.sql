DROP TRIGGER IF EXISTS "slot_guard_insert";
DROP TRIGGER IF EXISTS "slot_guard_update";
CREATE VIEW IF NOT EXISTS "OpsPipelineAccess" AS
SELECT u.id AS "opsId", j.id AS "jobId", j."clusterId"
FROM "User" u JOIN "Job" j ON j."institutionId"=u."institutionId"
WHERE u.role='PLACECOM_OPS' AND NOT EXISTS (
 SELECT 1 FROM "Application" a WHERE a."jobId"=j.id
 AND a.state NOT IN ('REJECTED','UNMATCHED','RELEASED','WITHDRAWN')
 AND (a."studentId"=u."studentId" OR EXISTS (
   SELECT 1 FROM "Recusal" r WHERE r."opsId"=u.id AND r."studentId"=a."studentId"
 ))
);
-- @statement
CREATE TRIGGER IF NOT EXISTS "ledger_no_update" BEFORE UPDATE ON "Ledger" BEGIN SELECT RAISE(ABORT,'LEDGER_APPEND_ONLY'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "ledger_no_delete" BEFORE DELETE ON "Ledger" BEGIN SELECT RAISE(ABORT,'LEDGER_APPEND_ONLY'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "shortlist_no_update" BEFORE UPDATE ON "Shortlist" BEGIN SELECT RAISE(ABORT,'SHORTLIST_APPEND_ONLY'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "shortlist_no_delete" BEFORE DELETE ON "Shortlist" BEGIN SELECT RAISE(ABORT,'SHORTLIST_APPEND_ONLY'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "application_guard_insert" BEFORE INSERT ON "Application" WHEN EXISTS (
  SELECT 1 FROM "Student" s JOIN "Job" j ON j.id=NEW."jobId" WHERE s.id=NEW."studentId"
  AND (s."institutionId"<>j."institutionId" OR (s."ppoAccepted" AND NOT s."ppoException" AND NEW.state IN ('APPLIED','SHORTLISTED','WAITLISTED','SCHEDULED','INTERVIEW_RANKED','MATCHED','FINALIZED')))
) BEGIN SELECT RAISE(ABORT,'APPLICATION_GOVERNANCE_LOCK'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "application_guard_update" BEFORE UPDATE ON "Application" WHEN EXISTS (
  SELECT 1 FROM "Student" s JOIN "Job" j ON j.id=NEW."jobId" WHERE s.id=NEW."studentId"
  AND (s."institutionId"<>j."institutionId" OR (s."ppoAccepted" AND NOT s."ppoException" AND NEW.state IN ('APPLIED','SHORTLISTED','WAITLISTED','SCHEDULED','INTERVIEW_RANKED','MATCHED','FINALIZED')))
) BEGIN SELECT RAISE(ABORT,'APPLICATION_GOVERNANCE_LOCK'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "slot_guard_insert" BEFORE INSERT ON "InterviewSlot" BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM "Application" a JOIN "OpsPipelineAccess" p ON p."jobId"=a."jobId"
  WHERE a.id=NEW."applicationId" AND p."opsId"=NEW."actorId"
 ) THEN RAISE(ABORT,'RECUSAL_FIREWALL_TRIGGERED') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM "InterviewSlot" s JOIN "Application" a ON a.id=s."applicationId"
  JOIN "Application" target ON target.id=NEW."applicationId"
  JOIN "Job" j ON j.id=a."jobId" JOIN "Job" other ON other.id=target."jobId"
  WHERE j."institutionId"=other."institutionId" AND s."applicationId"<>NEW."applicationId"
  AND a.state NOT IN ('WITHDRAWN','RELEASED','REJECTED','UNMATCHED')
  AND s."startsAt"<NEW."endsAt" AND NEW."startsAt"<s."endsAt"
  AND (s.panel=NEW.panel OR s.room=NEW.room OR a."studentId"=target."studentId")
 ) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "slot_guard_update" BEFORE UPDATE ON "InterviewSlot" BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM "Application" a JOIN "OpsPipelineAccess" p ON p."jobId"=a."jobId"
  WHERE a.id=NEW."applicationId" AND p."opsId"=NEW."actorId"
 ) THEN RAISE(ABORT,'RECUSAL_FIREWALL_TRIGGERED') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM "InterviewSlot" s JOIN "Application" a ON a.id=s."applicationId"
  JOIN "Application" target ON target.id=NEW."applicationId"
  JOIN "Job" j ON j.id=a."jobId" JOIN "Job" other ON other.id=target."jobId"
  WHERE j."institutionId"=other."institutionId" AND s."applicationId"<>NEW."applicationId"
  AND a.state NOT IN ('WITHDRAWN','RELEASED','REJECTED','UNMATCHED')
  AND s."startsAt"<NEW."endsAt" AND NEW."startsAt"<s."endsAt"
  AND (s.panel=NEW.panel OR s.room=NEW.room OR a."studentId"=target."studentId")
 ) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
-- @statement
CREATE VIEW IF NOT EXISTS "OpsPipelineBlocks" AS
SELECT u.id AS "opsId",j.id AS "jobId",j."clusterId" FROM "User" u JOIN "Job" j ON j."institutionId"=u."institutionId"
WHERE u.role='PLACECOM_OPS' AND NOT EXISTS (
  SELECT 1 FROM "OpsPipelineAccess" p WHERE p."opsId"=u.id AND p."jobId"=j.id
);
-- @statement
CREATE TRIGGER IF NOT EXISTS "ledger_no_replace" BEFORE INSERT ON "Ledger" WHEN EXISTS (
 SELECT 1 FROM "Ledger" WHERE "institutionId"=NEW."institutionId" AND sequence=NEW.sequence
) BEGIN SELECT RAISE(ABORT,'LEDGER_APPEND_ONLY'); END;
-- @statement
CREATE TRIGGER IF NOT EXISTS "shortlist_no_replace" BEFORE INSERT ON "Shortlist" WHEN EXISTS (
 SELECT 1 FROM "Shortlist" WHERE "jobId"=NEW."jobId" AND version=NEW.version
) BEGIN SELECT RAISE(ABORT,'SHORTLIST_APPEND_ONLY'); END;
