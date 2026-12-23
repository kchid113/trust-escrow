# TrustEscrow

A **B2C vendor-to-contractor escrow platform** that solves bilateral payment trust between vendors who hire independent contractors and the contractors who fulfill the work.

> **Reference Domain:** Airport & Corporate Chauffeur Services (**MetroExec Travel**)  
> **Target Stack:** Next.js (App Router, TypeScript) · Tailwind CSS · SQLite via Prisma ORM (designed for seamless upgrade to PostgreSQL, S3/R2, and Stripe Connect)

---

## Quick Start (Run Locally in 30 Seconds)

```bash
git clone https://github.com/kchid113/trust-escrow.git
cd trust-escrow
cp .env.example .env
npm install
npx prisma migrate dev
npm run db:seed
npm run dev
```

Open **http://localhost:3000** in your browser and follow the **2-Minute Guided Walkthrough** on the home page (everything runs locally with fake demo money—use the top bar or in-trip guided buttons to switch between Vendor, Driver, and Dispute Mediator).

---

## How It Works

```mermaid
flowchart LR
    A["1. Vendor Onboards & Author Template"] --> B["2. Contractor Connects & Reviews Terms"]
    B --> C["3. Contractor Signs Frozen Snapshot"]
    C --> D["4. Vendor Funds Escrow Vault"]
    D --> E["5. Contractor Completes Trip & Uploads Proof"]
    E --> F["6. Dual-Party Acceptance (or SLA/Arbiter)"]
    F --> G["7. Atomic Double-Entry Payout Release"]
```

1. **Vendor Onboarding & Boilerplate Templates:** Vendors define versioned boilerplate contracts with fillable `{{variables}}` and structured **Evidentiary Requirements** (GPS check-in, passenger boarding PIN/signature, drop-off/receipt photo, attestation).
2. **Contractor Connection & Immutable Snapshot Signing:** Drivers connect via invite code, review the frozen rendered contract and exact evidentiary checklist, and digitally sign against its SHA-256 hash—preventing post-signature bait-and-switch.
3. **Escrow Funding:** Vendor deposits the agreed fare into a segregated double-entry `ESCROW_HOLDING` account (simulated rail in MVP, behind a pluggable `PaymentRailProvider` ready for Stripe Connect). Drivers see a locked-funds guarantee before dispatching.
4. **Evidence Submission & Integrity Checks:** Drivers upload typed proof mapped 1:1 to each checklist requirement. Server-side validation checks magic bytes, SHA-256 content hashes (flagging cross-contract reuse), EXIF/GPS proximity, and boarding PIN verification.
5. **Dual-Party Acceptance & Anti-Hostage Safeguards:** Funds release atomically only when **both parties** accept (Driver completion attestation + Vendor item-by-item approval), with bounded revision loops, neutral Platform Arbiter split/full rulings for disputes, and a 48-hour review SLA auto-release so vendors cannot hold funds hostage indefinitely.

---

## Architecture & Specification Docs

| Document | Scope |
| :--- | :--- |
| [01-product-ux-spec.md](./docs/01-product-ux-spec.md) | Product overview, actors & permissions, end-to-end user journeys (happy path, revisions, disputes, SLA timeout, cancellations/no-shows), template & evidence UX model, dual-party acceptance policy, Next.js screen inventory, and pre-seeded MetroExec Travel demo scenario. |
| [02-data-model-ledger-fsm.md](./docs/02-data-model-ledger-fsm.md) | ER diagram, complete SQLite-compatible / Postgres-ready Prisma schema, canonical Contract & Escrow Finite State Machine (FSM) transition table, GAAP double-entry ledger journal entries & invariants, and `PaymentRailProvider` interface. |
| [03-system-api-security-spec.md](./docs/03-system-api-security-spec.md) | Next.js App Router modular monolith architecture, `src/` directory layout, REST API contracts with Zod schemas & idempotency rules, 6-stage evidence integrity & `StorageProvider` pipeline, SHA-256 hash-chained audit trail, RBAC matrix, fintech threat model, and phased MVP roadmap. |

---

## Phased Build Plan

- **Phase 0 (Foundation):** Next.js + Prisma (SQLite WAL) scaffold, core schema, FSM, double-entry ledger engine, hash-chained audit verifier, auth/RBAC, and MetroExec seed data.
- **Phase 1 (Templates & Signing):** Split-pane template & evidentiary checklist studio, vendor invites, contract creation with immutable snapshots, and hash-pinned driver signing.
- **Phase 2 (Escrow Funding):** `SimulatedEscrowRail`, idempotent escrow funding (`ESCROW_HOLDING`), boarding PIN issuance, and contract ledger viewer.
- **Phase 3 (Evidence & Dual-Party Release):** Hardened `LocalDiskStorage`, 6-stage upload verification, driver capture UI, vendor item-by-item review, revision loop, and atomic payout release.
- **Phase 4 (Disputes, SLA Timeout & Audit Console):** Dispute escalation, Arbiter workbench (full release, full refund, or split settlement), SLA auto-release worker + demo fast-forward, and cryptographic audit integrity verifier.
- **Phase 5 (Production Upgrade):** PostgreSQL row-level locking, S3/R2 presigned URLs with Object Lock, and Stripe Connect Express integration.
