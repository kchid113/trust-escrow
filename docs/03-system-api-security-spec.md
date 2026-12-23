# TrustEscrow — System Architecture, API Contracts, Evidence Integrity & Security Spec

---

## 1. System Architecture & Next.js Project Structure

### 1.1 High-Level Component Architecture

TrustEscrow is structured as a **modular monolith** inside Next.js App Router. Route Handlers act strictly as thin transport adapters (authentication, Zod validation, idempotency check, error mapping) delegating all business logic to pure domain services. External infrastructure (database, file storage, payment rails) is abstracted behind TypeScript provider interfaces so the MVP runs locally with SQLite + local disk + simulated ledger funding, while upgrading cleanly to PostgreSQL + S3/R2 + Stripe Connect without rewriting domain workflows.

```mermaid
flowchart LR
    subgraph Clients["Browser Clients"]
        VendorUI["Vendor Portal (Next.js RSC + Client)"]
        DriverUI["Driver Portal (Next.js RSC + Client)"]
        ArbiterUI["Arbiter Console (Next.js RSC + Client)"]
    end

    subgraph NextApp["Next.js App Router (TypeScript)"]
        Middleware["Auth & Session Guard (JWT Cookie + RBAC)"]
        API["REST Route Handlers (/api/v1/*)"]
        Cron["SLA & Timeout Worker (/api/internal/cron/*)"]
    end

    subgraph Domain["Domain Services Layer"]
        ContractSvc["Contract & Template Service (Snapshot Immutability)"]
        FSM["Escrow State Machine (Deterministic Transitions)"]
        EvidenceSvc["Evidence Verification Service (Hashing + EXIF + Rules)"]
        Ledger["Double-Entry Escrow Ledger Engine"]
        DisputeSvc["Dispute & Arbitration Service"]
        AuditSvc["Hash-Chained Audit Log Service"]
    end

    subgraph Providers["Pluggable Infrastructure Adapters"]
        StorageIF["StorageProvider Interface"]
        LocalDisk["LocalDiskStorage (MVP)"]
        S3Adapter["S3 / R2 Presigned Adapter (Prod)"]
        PayIF["PaymentRailProvider Interface"]
        MockPay["SimulatedEscrowRail (MVP)"]
        StripePay["Stripe Connect Adapter (Prod)"]
    end

    subgraph Data["Persistence Layer"]
        Prisma["Prisma ORM (Transactional Unit-of-Work)"]
        DB["SQLite (MVP) / PostgreSQL (Prod)"]
    end

    VendorUI --> Middleware
    DriverUI --> Middleware
    ArbiterUI --> Middleware
    Middleware --> API

    API --> ContractSvc
    API --> EvidenceSvc
    API --> DisputeSvc
    Cron --> FSM

    ContractSvc --> FSM
    EvidenceSvc --> FSM
    DisputeSvc --> FSM

    FSM --> Ledger
    FSM --> AuditSvc
    ContractSvc --> AuditSvc
    EvidenceSvc --> AuditSvc
    DisputeSvc --> AuditSvc

    EvidenceSvc --> StorageIF
    StorageIF --> LocalDisk
    StorageIF -. "Prod Swap" .-> S3Adapter

    Ledger --> PayIF
    PayIF --> MockPay
    PayIF -. "Prod Swap" .-> StripePay

    ContractSvc --> Prisma
    EvidenceSvc --> Prisma
    Ledger --> Prisma
    DisputeSvc --> Prisma
    AuditSvc --> Prisma
    Prisma --> DB
```

### 1.2 Core Architectural Invariants
1. **Single-Writer State Transitions:** Every contract lifecycle transition flows exclusively through `src/domain/fsm/contract-fsm.ts` inside a single database transaction alongside ledger postings and hash-chained audit appends.
2. **Double-Entry Ledger Source of Truth:** Money movement is strictly recorded as balanced `LedgerTransaction` + `LedgerEntry` rows (integer minor units) where `SUM(DEBIT) === SUM(CREDIT)`.
3. **Immutable Contract Snapshots:** Sending a contract freezes full rendered Markdown, resolved variables, financial terms, and evidentiary checklist into `ContractSnapshot` (`sha256Hash`). Editing a template creates a new version and never mutates active contracts.
4. **Provider-Isolated Storage & Payments:** Domain services depend only on `StorageProvider` and `PaymentRailProvider` wired via `src/lib/container.ts`.

### 1.3 Recommended `src/` Directory Layout

```text
trust-escrow/
├── docs/                                  # Architecture, product, data & security specs
├── prisma/
│   ├── schema.prisma                      # SQLite MVP schema (PG-compatible)
│   ├── migrations/
│   └── seed.ts                            # MetroExec Travel demo data (6 live lifecycle contracts)
├── storage/                               # Git-ignored local evidence vault (MVP only)
├── src/
│   ├── app/
│   │   ├── page.tsx                       # Landing & Demo Launcher
│   │   ├── (auth)/{login,register}/page.tsx
│   │   ├── connect/[inviteCode]/page.tsx  # Vendor invite redemption
│   │   ├── (dashboard)/
│   │   │   ├── layout.tsx                 # Role-aware shell + dev Demo Switcher
│   │   │   ├── vendor/                    # Dashboard, Templates, Drivers, Contracts/New, Wallet
│   │   │   ├── driver/                    # Dashboard, Connect, Trips, Payouts
│   │   │   └── arbiter/                   # Dispute Queue, Adjudication Workbench
│   │   ├── contracts/[contractId]/page.tsx # Shared 5-tab Contract & Escrow Room
│   │   └── api/
│   │       ├── internal/cron/timeouts/route.ts
│   │       └── v1/
│   │           ├── auth/{login,register,logout,me,demo-switch}/route.ts
│   │           ├── templates/route.ts
│   │           ├── templates/[templateId]/{route.ts,versions/route.ts}
│   │           ├── invites/{route.ts,[token]/accept/route.ts}
│   │           ├── contracts/route.ts
│   │           ├── contracts/[contractId]/
│   │           │   ├── route.ts
│   │           │   ├── send/route.ts
│   │           │   ├── sign/route.ts
│   │           │   ├── cancel/route.ts
│   │           │   ├── fund/route.ts
│   │           │   ├── evidence/{route.ts,submit/route.ts}
│   │           │   ├── review/route.ts
│   │           │   ├── disputes/route.ts
│   │           │   ├── ledger/route.ts
│   │           │   └── audit/{route.ts,verify/route.ts}
│   │           ├── evidence/[evidenceId]/download/route.ts
│   │           └── disputes/[disputeId]/{route.ts,resolve/route.ts}
│   ├── domain/
│   │   ├── fsm/{contract-fsm.ts,states.ts}
│   │   ├── ledger/{ledger-engine.ts,accounts.ts,invariants.ts}
│   │   ├── rules/evidentiary-evaluator.ts
│   │   └── services/
│   │       ├── template.service.ts
│   │       ├── invite.service.ts
│   │       ├── contract.service.ts
│   │       ├── evidence.service.ts
│   │       ├── review.service.ts
│   │       ├── dispute.service.ts
│   │       └── audit.service.ts
│   ├── providers/
│   │   ├── storage/{storage.interface.ts,local-disk.storage.ts,s3.storage.ts}
│   │   └── payments/{payment-rail.interface.ts,simulated.rail.ts,stripe-connect.rail.ts}
│   ├── security/{auth.ts,rbac.ts,idempotency.ts,crypto.ts,upload-sanitizer.ts}
│   ├── lib/{prisma.ts,container.ts,api-handler.ts,errors.ts}
│   └── schemas/{auth,template,contract,evidence,dispute}.schema.ts
└── tests/{unit,integration,e2e}/
```

### 1.4 Clean Upgrade Path (MVP → Production)

| Layer | MVP (Local / Demo) | Production Target |
| :--- | :--- | :--- |
| **Database** | SQLite (`WAL` + `busy_timeout=5000`) | PostgreSQL (`Serializable` / `SELECT ... FOR UPDATE`) |
| **File Storage** | `LocalDiskStorage` (`./storage/<contractId>/<uuid>`) | `S3Storage` (S3/R2 presigned PUT/GET + Object Lock) |
| **Payment Rails** | `SimulatedEscrowRail` | `StripeConnectRail` (PaymentIntents + Express Transfers + Webhooks) |
| **Job Scheduler** | `/api/internal/cron/timeouts` (`X-Cron-Secret`) | Vercel Cron / QStash / BullMQ calling same idempotent service |

---

## 2. REST API Contract (Next.js Route Handlers)

### Global Conventions
- **Base Path:** `/api/v1`
- **Auth:** HTTP-only, `SameSite=Lax`, `Secure` (prod) signed JWT cookie (`te_session`).
- **Idempotency:** State-mutating lifecycle/financial endpoints require `Idempotency-Key: <uuid-v4>`. Identical payload replays cached response; mismatched payload returns `409 IDEMPOTENCY_CONFLICT`.
- **Optimistic Concurrency:** Mutating contract endpoints require `expectedVersion: number` (`409 VERSION_CONFLICT` on mismatch).
- **Error Envelope:** `{ "error": { "code": "...", "message": "...", "details": {}, "requestId": "req_..." } }`.

### Endpoint Reference

#### Auth & Dev Switcher
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Public | Email/password sign-in, sets `te_session` cookie. |
| `POST /api/v1/auth/register` | Public | Create Vendor Admin or Driver account. |
| `POST /api/v1/auth/logout` | Any | Clears session cookie. |
| `GET /api/v1/auth/me` | Any | Returns authenticated profile, org membership, role, and `demoMode`. |
| `POST /api/v1/auth/demo-switch` | Dev Only | Switches demo persona (`sarah`, `marcus`, `elena`, `devon`). Hard-disabled unless `NODE_ENV !== "production" && ENABLE_DEMO_SWITCHER === "true"`. |

#### Templates & Evidentiary Rules
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `GET /api/v1/templates` | `VENDOR` (own), `ARBITER` | List templates with latest published version summary. |
| `POST /api/v1/templates` | `VENDOR` | Create template + initial `v1` version + typed evidentiary requirements. |
| `GET /api/v1/templates/[templateId]` | `VENDOR` (owner), `ARBITER` | Fetch template and immutable version history. |
| `POST /api/v1/templates/[templateId]/versions` | `VENDOR` (owner) | Publish immutable `v(N+1)` version (never edits previous versions). |

#### Invites & Connections
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/invites` | `VENDOR` | Create single-use invite (returns raw token once; stores SHA-256 hash). |
| `GET /api/v1/invites` | `VENDOR` (sent), `DRIVER` (matching email) | List pending/active connections & invites. |
| `POST /api/v1/invites/[token]/accept` | `DRIVER` | Redeem invite token or org `inviteCode`, activating `VendorContractorConnection`. |

#### Contracts, Snapshots & Signing
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/contracts` | `VENDOR` | Create draft contract from a published `ContractTemplateVersion` for a connected Driver. |
| `POST /api/v1/contracts/[contractId]/send` | `VENDOR` (party) | Freeze `ContractSnapshot` (`sha256Hash`) and transition `DRAFT → PENDING_CONTRACTOR_SIGNATURE`. |
| `GET /api/v1/contracts` | `VENDOR` (own), `DRIVER` (assigned), `ARBITER` | Paginated, status-filterable contract list. |
| `GET /api/v1/contracts/[contractId]` | Party or `ARBITER` | Full contract detail: snapshot, checklist, submissions, escrow balance, SLA countdown. |
| `POST /api/v1/contracts/[contractId]/sign` | `DRIVER` (party) | Requires `{ expectedVersion, acceptedSnapshotSha256, attestationText }`. Transitions `PENDING_CONTRACTOR_SIGNATURE → AWAITING_FUNDING`. |
| `POST /api/v1/contracts/[contractId]/cancel` | Party | Cancels pre-funding (`CANCELLED_BEFORE_FUNDING`) or triggers funded mutual/late-cancel settlement. |

#### Escrow Funding
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/contracts/[contractId]/fund` | `VENDOR` (party) | Locks funds via `PaymentRailProvider` into `ESCROW_HOLDING:<contractId>:USD` (`AWAITING_FUNDING → ACTIVE_FUNDED`). Returns one-time 6-digit `boardingPin` to Vendor (stored salted-hashed in DB). |

#### Evidence Upload & Bundle Submission
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/contracts/[contractId]/evidence` | `DRIVER` (party) | Upload file (`multipart/form-data`) or JSON telemetry mapped to `evidentiaryItemId`. Runs 6-stage verification pipeline (magic bytes, EXIF, SHA-256, duplicate check, geofence/PIN evaluation). |
| `GET /api/v1/contracts/[contractId]/evidence` | Party or `ARBITER` | Lists submissions by round with hashes, metadata, rule status, and `integrityFlags`. |
| `GET /api/v1/evidence/[evidenceId]/download` | Party or `ARBITER` | Authenticated stream with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`. |
| `POST /api/v1/contracts/[contractId]/evidence/submit` | `DRIVER` (party) | Verifies all `isRequired` items fulfilled, computes `evidenceBundleHash`, records `DualPartyAcceptance(CONTRACTOR)`, transitions to `EVIDENCE_SUBMITTED`, starts `reviewDeadlineAt`. |

#### Dual-Party Review, SLA Timeout & Disputes
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `POST /api/v1/contracts/[contractId]/review` | `VENDOR` (party) | Supports item-level adjudication (`ITEM_APPROVE` / `ITEM_FLAG`) and final decisions: **`FINAL_ACCEPT`** (requires `acceptedEvidenceBundleSha256`, atomically settles `ESCROW_RELEASE` + `CONTRACTOR_PAYOUT` → `COMPLETED_RELEASED`), **`REQUEST_REVISION`** (→ `REVISION_REQUESTED`), or **`OPEN_DISPUTE`** (→ `DISPUTED`). |
| `POST /api/internal/cron/timeouts` | `SYSTEM` (`X-Cron-Secret`) | Auto-releases expired `EVIDENCE_SUBMITTED` contracts (`now >= reviewDeadlineAt`, zero open disputes) idempotently. |
| `POST /api/v1/contracts/[contractId]/disputes` | Party | Escalates funded contract to `DISPUTED`, immediately nulling `reviewDeadlineAt`. |
| `GET /api/v1/disputes/[disputeId]` | Party or `ARBITER` | Full dispute dossier (snapshot, evidence versions, integrity flags, statements). |
| `POST /api/v1/disputes/[disputeId]/resolve` | `ARBITER` | Executes binding `FULL_RELEASE`, `FULL_REFUND`, or `SPLIT` (`contractorAwardGrossCents + vendorRefundCents === contract.amountCents`). |

#### Ledger & Tamper-Evident Audit
| Method & Path | Role | Summary |
| :--- | :--- | :--- |
| `GET /api/v1/contracts/[contractId]/ledger` | Party or `ARBITER` | Returns double-entry `LedgerTransaction` + `LedgerEntry` rows and computed balances. |
| `GET /api/v1/contracts/[contractId]/audit` | Party or `ARBITER` | Returns ordered hash-chained `AuditEvent` records (`seq = 1..N`). |
| `GET /api/v1/contracts/[contractId]/audit/verify` | Party or `ARBITER` | Recomputes SHA-256 hash chain from genesis + verifies evidence files on disk match stored `fileSha256`. |

---

## 3. Evidence Integrity & Tamper-Evident Audit Trail

### 3.1 6-Stage Evidence Ingestion Pipeline
1. **Size & Quota Gate:** Max **10 MB** per artifact, **50 MB** per contract, **25** artifacts per contract.
2. **Magic-Byte Verification (Never Trust `Content-Type`):** Sniff header bytes against strict allowlist (`JPEG`, `PNG`, `WebP`, `PDF`). Block `SVG`, `HTML`, `JS`, executables, and archives to eliminate stored XSS and polyglots.
3. **Metadata Extraction:** Parse EXIF (`DateTimeOriginal`, GPS coordinates, camera/software tags) via `exifr`; record authoritative server UTC receipt time and peppered uploader IP hash. Original bytes stay untouched for SHA-256 verification; inline UI thumbnails are generated via `sharp` (stripped of scripts/EXIF).
4. **SHA-256 Hashing & Cross-Contract Reuse Detection:** Compute streaming SHA-256; index lookup across all other contracts flags `DUPLICATE_ARTIFACT_CROSS_CONTRACT` if bytes match a prior job.
5. **Automated Rule Evaluation:** Compute Haversine distance against pickup/dropoff coordinates, verify `dropoffAt > pickupAt` and EXIF/server drift tolerance, and constant-time verify `scrypt(pin, salt) === boardingPinHash` (max 5 attempts).
6. **Atomic Storage Commit:** Persist via `StorageProvider.putObject(...)`, then insert `EvidenceSubmission` + `AuditEvent` in one Prisma transaction (with compensating storage delete on DB failure).

### 3.2 `StorageProvider` Interface
- **`LocalDiskStorage` (MVP):** Stores files outside `public/` (`./storage/contracts/<contractId>/<uuid>`), validates keys against strict regex + `path.resolve` prefix check (zero path traversal), and writes atomically via temp file + `fs.rename()`.
- **`S3Storage` (Prod):** `@aws-sdk/client-s3` with `ChecksumSHA256`, SSE-KMS/AES256, private ACL, 60-second presigned URLs, and optional S3 Object Lock (WORM).

### 3.3 Hash-Chained Audit Trail
Every contract maintains a monotonic sequence `seq = 1, 2, 3...`:
```text
payloadHash = SHA256_HEX(RFC8785_CanonicalJSON(event.metadata))
prevHash    = (seq === 1) ? "0000...0000" (64 zeros) : prevEvent.eventHash
eventHash   = SHA256_HEX(`${contractId}|${seq}|${action}|${actor}|${createdAtIso}|${payloadHash}|${prevHash}`)
```
- Captures `CONTRACT_CREATED`, `CONTRACT_SIGNED`, `ESCROW_FUNDED`, `EVIDENCE_UPLOADED`, `EVIDENCE_SUBMITTED`, `REVISION_REQUESTED`, `DUAL_PARTY_ACCEPTED`, `ESCROW_RELEASED`, `DISPUTE_OPENED`, and `DISPUTE_RESOLVED`.
- `/audit/verify` proves end-to-end integrity by verifying both the unbroken event hash chain and every evidence artifact's on-disk SHA-256 digest.

---

## 4. Security, RBAC & Fintech Threat Model

### 4.1 Resource-Level Ownership Authorization
Role checks alone are never sufficient—every query scopes by party ownership (`vendorOrgId` membership or `contractorUserId === user.id`, except `ARBITER` who must pass conflict-of-interest checks: `arbiterId !== vendorId && arbiterId !== contractorId`).

### 4.2 Threat Model & Concrete Mitigations

| # | Threat | Mitigation |
| :--- | :--- | :--- |
| **T1** | **Vendor Ghosting / Hostage Funds** | Frozen `reviewDeadlineAt` SLA + idempotent auto-release worker + Driver right to escalate unfair flags to Arbiter. |
| **T2** | **Fake / Reused / Backdated Evidence** | SHA-256 cross-contract duplicate detection, 6-digit Boarding PIN known only to Vendor/Passenger (5-attempt lockout), EXIF vs server timestamp drift checks, Haversine proximity signal, and Vendor dual-acceptance review window. |
| **T3** | **Double-Release / Race Conditions** | Mandatory `Idempotency-Key` store + single-transaction FSM/ledger commits + optimistic `version` checks + sorted `LedgerAccount` lock ordering + non-negative `ESCROW_HOLDING` guard. |
| **T4** | **Template Bait-and-Switch After Signing** | Append-only `ContractTemplateVersion` + frozen `ContractSnapshot` (`sha256Hash`) + hash-pinned Driver `/sign` verification. |
| **T5** | **IDOR / Cross-Tenant Leaks** | Resource-scoped Prisma queries, opaque CUID2 IDs, SHA-256 hashed invite tokens, private storage served strictly via authenticated download routes. |
| **T6** | **Stored XSS / Polyglot Uploads** | Strict magic-byte allowlist (no SVG/HTML/JS), hardened `Content-Disposition: attachment` + `CSP: default-src 'none'; sandbox`, `HttpOnly` session cookies. |
| **T7** | **Demo Switcher Abuse in Prod** | Dual-gate check (`NODE_ENV !== "production" && ENABLE_DEMO_SWITCHER === "true"`) verified in CI/build checks. |
| **T8** | **Retrospective DB / Audit Tampering** | Per-contract SHA-256 hash chain + Prisma append-only guard + SQLite/Postgres triggers/role revocations blocking `UPDATE`/`DELETE` on `AuditEvent` and `LedgerEntry`. |

---

## 5. Phased MVP Implementation Roadmap & Verification Plan

| Phase | Milestone | Key Deliverables & Exit Criteria |
| :--- | :--- | :--- |
| **Phase 0** | **Foundation & Invariants** | Next.js + Tailwind + Prisma (SQLite WAL) scaffold; full schema; FSM, double-entry ledger engine, hash-chained audit service; auth/RBAC/idempotency primitives; MetroExec `seed.ts`. **Exit:** Unit tests pass for FSM matrix, ledger zero-sum & non-negative invariants, and audit tamper detection. |
| **Phase 1** | **Templates, Invites & Signing** | Split-pane Template & Evidentiary Checklist Studio, invite redemption, contract creation freezing `ContractSnapshot`, hash-pinned Driver signing. **Exit:** Editing template creates `v2` without mutating existing `v1` contracts. |
| **Phase 2** | **Escrow Funding & Ledger UI** | `SimulatedEscrowRail`, idempotent `/fund` locking `ESCROW_HOLDING`, boarding PIN generation, contract Ledger tab. **Exit:** Concurrent duplicate `/fund` calls never double-fund escrow. |
| **Phase 3** | **Evidence Pipeline & Dual-Party Release** | `LocalDiskStorage`, 6-stage upload verification, Driver capture UI, Vendor item-by-item review, bounded revision loop, atomic dual-party release. **Exit:** Spoofed `.svg` rejected (`415`); reused photo flagged; approval zeroes escrow and credits driver. |
| **Phase 4** | **Disputes, SLA Timeout & Audit Console** | Dispute escalation, Arbiter 3-column workbench (full/split/refund), SLA auto-release cron + demo fast-forward trigger, `/audit/verify` UI. **Exit:** Split settlement zeroes escrow cleanly; expired SLA auto-releases idempotently. |
| **Phase 5** | **Production Readiness** | Swap to PostgreSQL (`FOR UPDATE`), `S3Storage` presigned URLs + Object Lock, `StripeConnectRail` + webhooks, production auth/observability. |

### Verification Test Tiers
- **Unit (Vitest):** Full FSM transition matrix (valid + illegal transitions), ledger zero-sum & over-release guards, hash-chain tamper detection (`brokenAtSeq`), Haversine/PIN/EXIF evaluator, magic-byte file validator.
- **Integration (Vitest + isolated SQLite DB):** Cross-tenant RBAC/IDOR suite, template bait-and-switch immutability test, 5x parallel `/review` + `/cron/timeouts` concurrency race test (asserting exactly 1 release and `ESCROW_HOLDING === 0`), cross-contract evidence duplicate alert test.
- **E2E (Playwright):** (1) MetroExec Golden Path (`MX-1001` sign → fund → upload 4 proofs → approve → verify ledger & `/audit/verify`); (2) Revision loop (`MX-1004` blurry photo `v1 → v2`); (3) Dispute & Split settlement (`MX-1005` Arbiter `$250/$40` ruling); (4) Vendor Ghosting Timeout (`MX-1003` SLA fast-forward auto-release).
