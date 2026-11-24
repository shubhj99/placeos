-- Create the non-owner clearplace_runtime login separately before granting access.
GRANT USAGE ON SCHEMA public TO clearplace_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO clearplace_runtime;
GRANT INSERT ON "Session","MagicLink","VerifiedClaim","Application","Recusal","Shortlist","InterviewSlot","Preference","Compensation","OptOut","CoercionReport","Passport","Ledger","PanelWindow","Referral" TO clearplace_runtime;
GRANT UPDATE ON "Institution","User","MagicLink","VerifiedClaim","Readiness","Student","Cluster","Job","Application","InterviewSlot","Preference","Compensation","OptOut","Passport","Referral" TO clearplace_runtime;
GRANT DELETE ON "Session","Recusal","VerifiedClaim","InterviewSlot" TO clearplace_runtime;
