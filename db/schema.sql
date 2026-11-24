-- Run as the schema owner after applying the Prisma schema.
BEGIN;
CREATE OR REPLACE VIEW "OpsPipelineAccess" AS
SELECT u.id AS "opsId",j.id AS "jobId",j."clusterId"
FROM "User" u JOIN "Job" j ON j."institutionId"=u."institutionId"
WHERE u.role='PLACECOM_OPS' AND NOT EXISTS (
 SELECT 1 FROM "Application" a WHERE a."jobId"=j.id
 AND a.state NOT IN ('REJECTED','UNMATCHED','RELEASED','WITHDRAWN')
 AND (a."studentId"=u."studentId" OR EXISTS (SELECT 1 FROM "Recusal" r WHERE r."opsId"=u.id AND r."studentId"=a."studentId"))
);
CREATE OR REPLACE FUNCTION clearplace_job_access(job_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS (
   SELECT 1 FROM public."Job" j JOIN public."User" u ON u."institutionId"=j."institutionId"
   WHERE j.id=job_key AND u.id=current_setting('app.actor_id',true)
   AND (u.role IN ('DEAN_AUDITOR','EXTERNAL_IPRS_AUDITOR','STUDENT')
     OR (u.role='RECRUITER_MAGIC_LINK' AND j."recruiterId"=u.id AND j.id=current_setting('app.job_scope',true))
     OR (u.role='PLACECOM_OPS' AND EXISTS (SELECT 1 FROM public."OpsPipelineAccess" p WHERE p."opsId"=u.id AND p."jobId"=j.id)))
 );
$$;
CREATE OR REPLACE FUNCTION clearplace_app_job(app_key text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT "jobId" FROM public."Application" WHERE id=app_key;
$$;
ALTER TABLE "Job" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Application" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InterviewSlot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PanelWindow" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS clearplace_job ON "Job";
CREATE POLICY clearplace_job ON "Job" USING (clearplace_job_access(id));
DROP POLICY IF EXISTS clearplace_app ON "Application";
CREATE POLICY clearplace_app ON "Application" USING (clearplace_job_access("jobId"));
DROP POLICY IF EXISTS clearplace_slot ON "InterviewSlot";
CREATE POLICY clearplace_slot ON "InterviewSlot" USING (clearplace_job_access(clearplace_app_job("applicationId")));
DROP POLICY IF EXISTS clearplace_window ON "PanelWindow";
CREATE POLICY clearplace_window ON "PanelWindow" USING (clearplace_job_access("jobId"));
CREATE OR REPLACE FUNCTION clearplace_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'APPEND_ONLY'; END $$;
CREATE OR REPLACE TRIGGER no_ledger_edits BEFORE UPDATE OR DELETE OR TRUNCATE ON "Ledger" FOR EACH STATEMENT EXECUTE FUNCTION clearplace_immutable();
CREATE OR REPLACE TRIGGER no_shortlist_edits BEFORE UPDATE OR DELETE OR TRUNCATE ON "Shortlist" FOR EACH STATEMENT EXECUTE FUNCTION clearplace_immutable();
CREATE OR REPLACE FUNCTION clearplace_ppo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM "Student" s JOIN "Job" j ON j.id=NEW."jobId" WHERE s.id=NEW."studentId"
 AND (s."institutionId"<>j."institutionId" OR (s."ppoAccepted" AND NOT s."ppoException" AND
 NEW.state IN ('APPLIED','SHORTLISTED','WAITLISTED','SCHEDULED','INTERVIEW_RANKED','MATCHED','FINALIZED')))) THEN
  RAISE EXCEPTION 'APPLICATION_GOVERNANCE_LOCK';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER ppo_guard BEFORE INSERT OR UPDATE ON "Application" FOR EACH ROW EXECUTE FUNCTION clearplace_ppo();
CREATE OR REPLACE FUNCTION clearplace_slot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public."Institution" i JOIN public."Job" j ON j."institutionId"=i.id
 JOIN public."Application" a ON a."jobId"=j.id WHERE a.id=NEW."applicationId" FOR UPDATE OF i;
 IF NOT EXISTS (SELECT 1 FROM public."Application" a JOIN public."OpsPipelineAccess" p ON p."jobId"=a."jobId"
 WHERE a.id=NEW."applicationId" AND p."opsId"=NEW."actorId") THEN RAISE EXCEPTION 'RECUSAL_FIREWALL_TRIGGERED'; END IF;
 IF EXISTS (
 SELECT 1 FROM public."InterviewSlot" s JOIN public."Application" a ON a.id=s."applicationId"
 JOIN public."Application" target ON target.id=NEW."applicationId"
 JOIN public."Job" j ON j.id=a."jobId" JOIN public."Job" other ON other.id=target."jobId"
 WHERE j."institutionId"=other."institutionId" AND s."applicationId"<>NEW."applicationId"
 AND a.state NOT IN ('WITHDRAWN','RELEASED','REJECTED','UNMATCHED')
  AND s."startsAt"<NEW."endsAt" AND NEW."startsAt"<s."endsAt"
 AND (s.panel=NEW.panel OR s.room=NEW.room OR a."studentId"=target."studentId")
 ) THEN RAISE EXCEPTION 'SLOT_CONFLICT'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER slot_guard BEFORE INSERT OR UPDATE ON "InterviewSlot" FOR EACH ROW EXECUTE FUNCTION clearplace_slot_guard();
-- Exposes blocked roles only inside server-side checks. Never returned by the API.
CREATE OR REPLACE VIEW "OpsPipelineBlocks" AS
SELECT u.id AS "opsId",j.id AS "jobId",j."clusterId" FROM "User" u JOIN "Job" j ON j."institutionId"=u."institutionId"
WHERE u.role='PLACECOM_OPS' AND NOT EXISTS (
  SELECT 1 FROM "OpsPipelineAccess" p WHERE p."opsId"=u.id AND p."jobId"=j.id
);
CREATE OR REPLACE FUNCTION clearplace_busy_slots() RETURNS TABLE(id text,"studentId" text,panel text,room text,start timestamp,"end" timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT s."applicationId",ap."studentId",s.panel,s.room,s."startsAt",s."endsAt"
  FROM public."InterviewSlot" s JOIN public."Application" ap ON ap.id=s."applicationId" JOIN public."Job" j ON j.id=ap."jobId"
  JOIN public."User" u ON u."institutionId"=j."institutionId"
  WHERE ap.state NOT IN ('WITHDRAWN','RELEASED','REJECTED','UNMATCHED') AND u.id=current_setting('app.actor_id',true) AND u.role='PLACECOM_OPS';
$$;
COMMIT;
