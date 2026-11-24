# ClearPlace OS 2.0

A placement clearinghouse and governance workspace for Indian business schools. It uses verified claims for role fit, settles mutually ranked interviews by student-proposing deferred acceptance, and records sensitive overrides in a signed, append-only ledger.

## Run the synthetic campus

Requires Node.js 24 and npm. The demo uses SQLite and needs no API key.

```sh
npm ci
npm run demo
```

Open **http://127.0.0.1:3000**. Choose any of the five personas. The demo persists its database and signing material in `.placeos/`. The seed is repeatable and preserves existing demo actions. It refreshes one-time recruiter links in an ignored file. The companies and people are synthetic demonstration fixtures, with company names used illustratively. They do not imply affiliation or engagement.

| Try | Path |
|---|---|
| Verified facts and gap diagnostics | Student → Active candidate → Resume PDF and Application tracker |
| PPO lock, active cooling or passport | Student → choose a student scenario in the top bar |
| Blind matching and signed revisions | Recruiter → Bain signed v2 history, or a different seeded role with an unpublished pool |
| Recusal | PlaceCom → Show applicant conflict → Test a sealed pipeline → Dean ledger |
| Clash-free scheduling | PlaceCom → Live scheduling rehearsal → Optimize slots |
| Cluster clearing | PlaceCom with no conflict, or Dean → clear Day 0 clusters in order |
| Audit evidence | Dean or External Auditor → Verify chain integrity and export IPRS |
| Referral consent | Student → Talent passport → open the shared profile or change sharing |

## Project tree

```text
app/                       Next.js dashboards, API, magic links, public passports
prisma/schema.prisma       PostgreSQL data model
prisma/sqlite.prisma       Local SQLite model with the same entities
prisma/seed.ts             40 students, six recruiter brands and governance scenarios
lib/                       Matching, recusal, deferred acceptance, scheduling, IPRS and hash-chain modules
src/                       Auth, validated contracts, transactions, scoring and application workflows
db/                        SQL governance guards and PostgreSQL runtime grants
scripts/                   Local bootstrap and deployment operator utilities
tests/                     Algorithm, governance and synthetic HTTP checks
client-materials/          Capability, stress-test and pricing materials
```

## Algorithms and policy

- **Blind fit** uses a fixed 50/50 combination of the JD vector and mean of three to five normalized benchmark vectors. Cosine similarity applies after binary cutoffs. The default is deterministic TF-IDF with binary term frequency, unigrams and bigrams. A role-specific HMAC produces stable blind IDs. Tenure uses the longest verified matching spell because evidence does not include start and end dates. The optional OpenAI hook uses the same centroid construction and falls back to TF-IDF on timeout or invalid output.
- **Deferred acceptance** operates on the mutually acceptable submitted ranks and capacities at the time of clearing. The independent verifier enumerates potential blocking pairs. That result speaks to the frozen market, not the fairness of interview rankings or the optimality of later waitlist backfills. Under the dream policy, a higher-tier dream match releases the previous seat and backfills from the previous signed waitlist within the settlement transaction.
- **Scheduling** uses deterministic constrained-first assignment across 30-minute windows, with an idle-gap heuristic. It detects candidate, panel and room clashes and reports unassigned interviews. It can leave feasible assignments unused when a global rearrangement would be required.
- **IPRS implementation profile** uses the compensation heads and ESOP fallback in the build brief. Values are integer minor units. Reports separate currencies and show min, max, mean and median by market, sector, function and city. A matched offer needs compensation to finalise. The implementation and exports can support review by an institution and its appointed auditor. [IIM Ahmedabad placement reporting](https://iima.ac.in/academics/mba/career-and-placement)
- **Audit and signatures** serialize institution writes, canonically encode event material and use SHA-256 hash chaining and Ed25519 signatures. Verification proves consistency against the stored head and signing key. An independently stored head and pinned public key are needed to identify administrator rollback, key replacement or deletion of a valid suffix.
- **Privacy** pauses placement settlement during a pending opt-out and keeps coercion messages AES-256-GCM encrypted, omits student identifiers and timestamps from report rows, and provides access to the Chair and external auditor. Identifying text and access logs can still undermine anonymity. Passport publication is student-controlled. The public referral flow queues a request for the institution.

## PostgreSQL bootstrap

Use an empty development database and a separate schema-owner connection. Apply the Prisma schema once with `npm run db:postgres` using that owner connection, then run `db/schema.sql` and `db/runtime-grants.sql` through `psql` as the owner. Create the `clearplace_runtime` login before granting it access. Connect the running app as that non-owner role. Use reviewed versioned migrations for subsequent deployments.

Set `DATABASE_URL`, `APP_ORIGIN`, `CLEARPLACE_SIGNING_KEY` (Ed25519 PKCS#8 PEM), and two independent 32-byte Base64 secrets in `CLEARPLACE_VAULT_KEY` and `CLEARPLACE_BLIND_KEY`. Configure institutional users and jobs with an owner/admin provisioning workflow. Keep the demo disabled. Where authorised, configure an OpenAI key and provider-side spend limit. Tags and job and benchmark text may be transmitted to the embedding provider.

The maintenance action processes due opt-outs and post-Day-3 passports. Schedule a periodic authenticated call to `POST /api/place` with JSON `{"action":"maintenance","institutionId":"<id>"}` and a bearer token matching `CLEARPLACE_MAINTENANCE_TOKEN`. An authorised Chair can run the same actions from the UI. The app stores referral requests and an approved status for the institution to arrange introductions.

## Checks

```sh
npm run check
npm test
npm run build
```

See [capability and readiness notes](client-materials/CAPABILITY.md), [review prompt](client-materials/STRESS-TEST-PROMPT.md) and [proposed pricing](client-materials/PRICING.md). The [client one-pager](output/pdf/clearplace-os-one-pager.pdf) is ready to share.
