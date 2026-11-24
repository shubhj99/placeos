# ClearPlace OS v2.0 | Capability note

ClearPlace OS gives a business school one workflow for verified placement evidence, blind shortlists, conflict-safe interview operations and auditable cluster decisions. The synthetic campus contains 40 MBA candidates, six illustrative recruiter brands, two ready-to-clear Day 0 clusters, 12 historical finalised offers, four PPO locks and five shared synthetic passports.

| Capability | Demo evidence |
|---|---|
| Verified fact ledger and T−90 readiness | Compare student claim states with the resume export. Review four readiness pillars and assign a mentor. |
| Role fit and shortlist history | Rank a blinded pool from a JD and three to five benchmarks. Publish N plus a waitlist. Open the signed shortlist diff and inspect the student diagnostic. |
| Recusal and PPO controls | Switch to the applicant coordinator and attempt to schedule a sealed role. Check the durable denial as Dean. Select the PPO student to see the application lock. |
| Scheduling and clearing | Optimize 30-minute slots across competing panels. Run student-proposing deferred acceptance and inspect the zero-blocking-pair result for its recorded market. |
| Compensation and consent | Export the IPRS implementation-profile report in JSON or CSV. Review the student-controlled cooling period and encrypted auditor inbox. |
| Institutional memory and referrals | Inspect three years of seeded conversion and joining data. Verify a signed public passport and submit a referral request for Chair review. |

## Pilot dependencies

- The sandbox uses synthetic records. Registrar API and EPFO OCR labels demonstrate provenance, and the DigiLocker label identifies a mock. Live verifier integrations, roster import, recruiting email delivery, and institutional identity provisioning require implementation or integration work.
- PostgreSQL is the intended pilot database. Use a separate schema owner and non-owner runtime login, validate its permissions in the target environment, and anchor signatures and ledger heads independently. Local SQLite has a guarded application read path and database write triggers.
- The compensation export implements the brief's calculation profile. Have the school and an independent auditor confirm component definitions, ESOP treatment, small-cell disclosure and reporting scope before relying on it for publication.
- The scheduler uses a greedy heuristic. A feasibility solver is appropriate if pilot data reveals scarce-capacity cases in which rearranging existing slots materially improves coverage.
- The bridge queues an institutional introduction. Actual contact and introductions follow the school's consent and verification workflow.
