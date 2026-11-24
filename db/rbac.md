# Database authorization

Use `prisma/schema.prisma` for PostgreSQL and `prisma/sqlite.prisma` for the local demo. Both databases install append-only ledger and shortlist guards, PPO checks, and slot collision and recusal triggers. PostgreSQL additionally enforces row-level policies on job, application, slot and panel-window reads for a non-owner runtime role. SQLite has no per-user row privileges. The application reads its guarded access view and SQLite triggers independently guard slot writes.

| Persona | Read | Write |
|---|---|---|
| Student | Own evidence, applications, preferences and vault, and the institutional job board | Own claim drafts, applications, preferences, opt-out, and passport consent |
| Recruiter magic link | One company role. Blind applicants and the identities in their own published shortlist/waitlist | Job evidence profile, publication, signed spot-add, panel windows, interview order and compensation |
| PlaceCom Ops | Unsealed pipelines, readiness and aggregate historical CRM | Proof decisions, mentor assignments, permitted scheduling and conflict declarations |
| Dean / Chair | Audit and institutional reporting, flag inbox, recusal events and referral queue | Cluster policy, signed PPO exceptions, permitted settlement and referral review |
| External IPRS auditor | Audit ledger, aggregate compensation report and flag inbox | Read-only |

All browser mutations require a same-origin request and a server-held session. Demo persona switching is restricted to explicitly enabled local SQLite. Database credentials are service credentials. Run the migrations and seed trusted production users with a separate owner credential. Set up PostgreSQL guards and runtime grants before handing the app database to its runtime login. No end user receives a database connection string.
