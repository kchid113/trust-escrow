# TrustEscrow — Product & UX Specification

> **Target Stack:** Next.js (App Router, TypeScript) · Tailwind CSS · SQLite (Prisma ORM)  
> **Reference Domain:** B2C / Vendor-to-Contractor Chauffeur & Airport Travel Services (**MetroExec Travel**)

---

## 1. Product Overview & Value Proposition

### The Core Trust Problem
In vendor-to-independent-contractor engagements (chauffeur dispatch, field technicians, event staffing, delivery charters), payment friction comes from **bilateral uncertainty**:
- **Contractors (Drivers)** risk completing high-cost work (fuel, tolls, wait time, vehicle depreciation) only to suffer late payments, ghosted invoices, or arbitrary post-hoc deductions.
- **Vendors (Travel Operators)** risk paying upfront or releasing funds for unverified service—late pickups, wrong drop-off locations, missing receipts, or driver no-shows that damage VIP client relationships.

### How TrustEscrow Solves It
TrustEscrow binds **pre-funded contractual escrow** to a **structured, contract-specific Evidentiary Checklist** and a **Dual-Party Acceptance Protocol** protected by **anti-hostage SLA timers**:
1. Terms and proof-of-fulfillment rules are locked *before* work starts.
2. Funds are visibly locked in escrow *before* the contractor dispatches.
3. Payout releases *only* when both parties attest/accept the evidence package—or when an objective SLA timeout or neutral Platform Arbiter resolves a deadlock.

### Value Proposition Matrix

| Stakeholder | Core Fear Eliminated | TrustEscrow Guarantee |
| :--- | :--- | :--- |
| **Vendor** *(e.g., MetroExec Travel)* | Paying for unperformed, late, or unverified trips | Funds stay locked in escrow until every required proof item (GPS arrival, passenger PIN/signature, drop-off photo) is submitted and approved—or ruled on by an arbiter. |
| **Contractor** *(Independent Driver)* | Completing a trip and getting stiffed, delayed, or arbitrarily docked | Guaranteed payout visibility *before* turning the ignition (`ACTIVE_FUNDED` lock badge); immutable contract snapshot; strict 48h vendor review SLA prevents funds from being held hostage. |
| **Platform** *(TrustEscrow)* | Subjective "he-said / she-said" payment disputes | Structured evidentiary artifacts + tamper-evident hash-chained audit log turn subjective disputes into fast, deterministic rulings. |

### MVP Architectural Boundaries
- **Simulated Double-Entry Escrow Ledger:** Implemented in SQLite/Prisma (`LedgerAccount`, `LedgerTransaction`, `LedgerEntry`) supporting Vendor External Clearing, Contract Escrow Holding, Contractor Payable, Platform Fee, and Contractor External Payout. Wrapped behind a `PaymentRailProvider` interface so Stripe Connect / ACH rails drop in post-MVP without changing UX or domain states.
- **Evidence Storage:** Local filesystem (`/storage`, outside `public/`, served via authenticated route handler) behind a `StorageProvider` interface (swappable for S3/R2).
- **Demo Ergonomics:** Full email/password auth plus a dev-only **Role Switcher Bar** and **SLA Fast-Forward trigger** so reviewers can experience all three personas and timeout flows immediately.

---

## 2. Actors & Roles

### Role Definitions
1. **Vendor Admin / Operator** *(e.g., Operations Director / Dispatcher at MetroExec Travel)*
   - Owns the organization's versioned boilerplate contract templates and reusable Evidentiary Requirement sets.
   - Generates invite links/codes to onboard independent contractors into their approved roster.
   - Instantiates trip contracts from templates, funds escrow, inspects submitted evidence item-by-item, approves payout, requests revisions, or opens formal disputes.
2. **Contractor / Driver** *(Independent Chauffeur)*
   - Connects to one or more vendors via invite link/code.
   - Reviews exact frozen contract terms, fare breakdown, cancellation/wait-time rules, and required evidence *before* signing.
   - Verifies escrow lock status prior to starting the job.
   - Captures and uploads typed evidence against the checklist, signs final Completion Attestation, responds to revision requests, and tracks released payouts.
3. **Platform Arbiter** *(TrustEscrow Dispute Resolution Specialist)*
   - Passive during happy-path transactions; gains adjudication access when a contract enters `DISPUTED`.
   - Reviews frozen contract snapshot, timestamped evidence versions, integrity flags, revision history, and party statements.
   - Issues binding rulings: `FULL_RELEASE` (100% to driver), `SPLIT` (custom split), or `FULL_REFUND` (100% refund to vendor).

### Permissions Matrix

| Capability | Vendor Admin | Contractor (Driver) | Platform Arbiter |
| :--- | :---: | :---: | :---: |
| Create / version contract templates & evidence checklists | Yes | No | Read-only (in dispute) |
| Generate vendor invite codes & manage connected roster | Yes | No | No |
| Accept vendor invite / connect to vendor | No | Yes | No |
| Create draft contract & send to connected driver | Yes | No | No |
| Review & digitally sign frozen contract snapshot | Pre-bound on send | Yes | Read-only |
| Fund escrow via `PaymentRailProvider` | Yes | No | No |
| Upload evidence items & sign Completion Attestation | No | Yes | Read-only |
| Review evidence item-by-item (`APPROVED` / `REVISION_REQUESTED`) | Yes | No | Read-only |
| Trigger final Dual-Party Payout Release | Yes (after driver attest) | No | Yes (via ruling) |
| Escalate flagged item / deadlock to Formal Dispute | Yes | Yes | No |
| Issue binding dispute ruling & split escrow funds | No | No | Yes |

---

## 3. End-to-End User Journeys

### Canonical Lifecycle Overview

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING_CONTRACTOR_SIGNATURE : Vendor sends frozen snapshot
    PENDING_CONTRACTOR_SIGNATURE --> CANCELLED_BEFORE_FUNDING : Driver declines / Vendor withdraws
    PENDING_CONTRACTOR_SIGNATURE --> AWAITING_FUNDING : Driver signs snapshot hash
    AWAITING_FUNDING --> CANCELLED_BEFORE_FUNDING : Unfunded cancel / deadline missed
    AWAITING_FUNDING --> ACTIVE_FUNDED : Vendor funds escrow
    ACTIVE_FUNDED --> REFUNDED_TO_VENDOR : Mutual cancel / verified driver no-show
    ACTIVE_FUNDED --> EVIDENCE_SUBMITTED : Driver uploads all required proofs + attests
    EVIDENCE_SUBMITTED --> REVISION_REQUESTED : Vendor flags item(s) [round <= max]
    REVISION_REQUESTED --> EVIDENCE_SUBMITTED : Driver uploads v2 + re-attests
    REVISION_REQUESTED --> DISPUTED : Driver contests flag
    EVIDENCE_SUBMITTED --> DISPUTED : Vendor opens formal dispute
    EVIDENCE_SUBMITTED --> COMPLETED_RELEASED : Vendor accepts all items (or 48h SLA expires)
    DISPUTED --> COMPLETED_RELEASED : Arbiter rules FULL_RELEASE
    DISPUTED --> RESOLVED_SPLIT : Arbiter rules SPLIT
    DISPUTED --> REFUNDED_TO_VENDOR : Arbiter rules FULL_REFUND
```

*(See [02-data-model-ledger-fsm.md](./02-data-model-ledger-fsm.md) for the complete transition table including `FUNDING_IN_PROGRESS` for async payment rails.)*

---

### Journey A: Happy Path — MetroExec VIP Airport Transfer (`JFK → Midtown`)

1. **Vendor Onboarding & Template Authoring**
   - Sarah Chen (MetroExec Travel) signs up, tops up MetroExec's simulated funding balance (`$5,000.00`), and creates template **"VIP Airport & Corporate Charter Agreement v1"**.
   - She authors boilerplate legal prose with `{{variables}}` (`{{pickup_location}}`, `{{dropoff_location}}`, `{{pickup_datetime}}`, `{{fare_amount}}`, `{{wait_time_rate}}`, `{{cancellation_window_hours}}`, `{{no_show_fee_percent}}`) and defines **4 mandatory evidentiary requirements**:
     1. *Pickup Arrival Check-In* (`GPS_TIMESTAMP` — within 800m of pickup, server UTC timestamp logged)
     2. *Passenger Boarding Confirmation* (`SIGNATURE_PIN` — 6-digit trip PIN or passenger signature)
     3. *Drop-Off Arrival & Odometer/Receipt Photo* (`PHOTO` + `GPS_TIMESTAMP` — curbside/meter/toll receipt photo)
     4. *Post-Trip Service Attestation* (`ATTESTATION` — vehicle checked, zero incidents)
2. **Contractor (Driver) Onboarding & Connection**
   - Independent chauffeur Marcus Vance receives invite link `/connect/METRO-VIP-2026`.
   - He registers/logs in, adds vehicle details (2025 Mercedes-Benz S580, TLC/Chauffeur ID), and clicks **Connect to MetroExec Travel**. He appears as `ACTIVE` in MetroExec's roster.
3. **Contract Instantiation & Digital Signature**
   - Sarah creates Trip `#MX-1001` from the template: JFK Terminal 4 → The Plaza Hotel, `$260.00` fare, pickup `2026-12-24 14:30 EST`, 2-hour cancellation window, 50% no-show kill fee.
   - Sending freezes an immutable `ContractSnapshot` (`sha256Hash`).
   - Marcus opens the Contract Room, inspects the frozen rendered contract and the 4-item Evidentiary Checklist preview, types his full legal name, checks consent, and clicks **Accept & Sign Contract**. Status → `AWAITING_FUNDING`.
4. **Escrow Funding & Lock Confirmation**
   - Sarah sees the signed badge and clicks **Fund Escrow (`$260.00`)**.
   - Atomically: `$260.00` debits `VENDOR_EXTERNAL` and credits Contract `#MX-1001`'s `ESCROW_HOLDING` account. System generates a one-time **Passenger Boarding PIN** (e.g., `482917`) shown to Sarah (to share with the VIP passenger) and stored salted-hashed in the DB.
   - Marcus sees a prominent emerald banner: **"Escrow Funded (`$260.00` Locked) — Safe to Dispatch"**. Status → `ACTIVE_FUNDED`.
5. **Trip Execution & Evidence Submission**
   - At JFK Terminal 4, Marcus taps **Capture GPS Check-In** on Item #1 (records lat/lng + server UTC timestamp; advisory badge reads *"0.1 mi from JFK T4 · On Time"*).
   - When the VIP passenger boards, Marcus enters the passenger's 6-digit PIN `482917` (or uses canvas signature fallback) on Item #2 → instant `PIN_VERIFIED` check.
   - At The Plaza Hotel, Marcus uploads the drop-off odometer/curbside receipt photo + captures drop-off GPS on Item #3.
   - Marcus checks the Post-Trip Attestation box on Item #4.
6. **Dual-Party Acceptance & Escrow Release**
   - **Party 1 (Driver Attestation):** With 4/4 required items fulfilled, Marcus clicks **Review & Attest Completion**, checks the authenticity statement, and submits. Status → `EVIDENCE_SUBMITTED`. The **48-hour Vendor Review SLA countdown** begins.
   - **Party 2 (Vendor Item-by-Item Review):** Sarah opens `#MX-1001`, inspects each of the 4 items (along with automated integrity badges), clicks **Approve** on each (`4/4 Approved`), and clicks **Accept Fulfillment & Release `$260.00`**.
   - **Settlement:** `ESCROW_HOLDING` debits `$260.00` → `CONTRACTOR_PAYABLE` (and `PLATFORM_FEE`, if configured) → `CONTRACTOR_EXTERNAL` disbursement. Status → `COMPLETED_RELEASED` (`releaseReason: DUAL_PARTY_ACCEPTANCE`). Both parties receive a downloadable Settlement Receipt.

---

### Journey B: Revision Loop (Soft Rejection — Blurry Receipt Photo)
- Marcus submits all 4 items for `#MX-1004` (`Midtown → JFK T8`, `$180.00`).
- Sarah approves Items #1, #2, and #4, but flags Item #3 (`Drop-Off Odometer & Toll Receipt Photo`) with reason code `BLURRY_OR_UNREADABLE` and note: *"Odometer digits and EZ-Pass receipt total are unreadable due to motion blur. Please re-upload a clear photo."*
- Status transitions to `REVISION_REQUESTED` (**Round 1 of 2**). Vendor review SLA timer pauses.
- Marcus gets an amber action alert pointing directly to Item #3. He uploads `v2` (a sharp photo of the receipt + trip summary); `v1` remains archived in the item's expandable history.
- Marcus re-signs the Completion Attestation. Status returns to `EVIDENCE_SUBMITTED` with a fresh 24-hour vendor review window. Sarah approves Item #3 and releases `$180.00`.

---

### Journey C: Formal Dispute & Platform Arbiter Resolution
- On `#MX-1005` (`Teterboro FBO → Wall Street`, `$290.00`), Elena Rostova's Pickup GPS Check-In timestamp is 28 minutes after scheduled pickup (`09:28` vs `09:00`).
- Sarah flags Item #1 (`WRONG_LOCATION_OR_TIME`) and requests a `$75.00` late-arrival deduction per the contract's tardiness clause.
- Elena contests the deduction, attaching an FBO tarmac security hold notice photo in her rebuttal and clicking **Disagree & Escalate to Arbiter**.
- Status → `DISPUTED`. Funds (`$290.00`) remain frozen; SLA auto-release pauses.
- Both parties have 24 hours to submit a final written statement (max 1,000 chars) + optional supporting attachment.
- Platform Arbiter Devon Park opens `/arbiter/disputes/MX-1005`, seeing side-by-side: frozen contract clause (`15-min grace period, $50 late credit unless airport/FBO delay documented`), GPS metadata, and Elena's FBO delay slip.
- Arbiter rules **`SPLIT`** (`$250.00` gross to Elena, `$40.00` refund to MetroExec) with written rationale. Atomic ledger split executes immediately; status → `RESOLVED_SPLIT`.

---

### Journey D: Vendor Ghosts After Evidence Submission (Anti-Hostage Timeout)
- Elena submits and attests all 4 evidence items on `#MX-1003` (`$320.00`).
- The 48-hour Vendor Review SLA countdown starts. In-app warning banners trigger at `T+24h` ("24h left to review") and `T+42h` ("URGENT: Auto-release in 6 hours").
- Sarah takes no action by `T+48h`.
- Background/on-demand SLA evaluator transitions `#MX-1003` to `COMPLETED_RELEASED` (`releaseReason: AUTO_RELEASE_TIMEOUT`), records a system `DualPartyAcceptance` (`isAutoRelease: true`), logs an audit event, and automatically settles `$320.00` to Elena.

---

### Journey E: Cancellations, Passenger No-Show & Driver No-Show
1. **Unfunded Start Guardrail:** Before escrow is `ACTIVE_FUNDED`, the driver's Evidence Upload controls are locked with a clear banner: *"Do not start trip until vendor funds escrow."* If vendor fails to fund within 24h of signature (or by `pickup_datetime - 2h`), contract transitions to `CANCELLED_BEFORE_FUNDING`.
2. **Pre-Trip Vendor Cancellation:**
   - **Outside penalty window** (`> {{cancellation_window_hours}}` before pickup): Mutual/policy cancel refunds 100% of escrow to Vendor (`REFUNDED_TO_VENDOR`).
   - **Inside penalty window** (`<= {{cancellation_window_hours}}`): UI shows the contract's late-cancellation split (e.g., 25% kill fee to driver, 75% refund to vendor). Confirmed split settles atomically (`RESOLVED_SPLIT`).
3. **Passenger No-Show (Driver Protected):**
   - Driver arrives at pickup, logs Pickup GPS on time, waits `{{wait_time_minutes}}` (e.g., 30 min), clicks **Report Passenger No-Show**, and submits required No-Show Proof (Pickup GPS + Wait-End GPS + call/SMS log screenshot).
   - Enters standard 48h Vendor Review for the contractual No-Show Fee (`{{no_show_fee_percent}}`).
4. **Driver No-Show:**
   - If driver has not logged Pickup GPS by `pickup_datetime + 30 min`, vendor sees **Claim Driver No-Show**.
   - Driver gets a 2-hour rebuttal window to upload proof of presence or contest; if uncontested, 100% refunds to vendor (`REFUNDED_TO_VENDOR`); if contested, escalates to Arbiter (`DISPUTED`).

---

## 4. Contract Template & Evidentiary Requirements Model

### Boilerplate Template Authoring UX
Vendors configure reusable legal templates via a **Split-Pane Template Studio**:
- **Left Pane — Boilerplate Editor & Variable Palette:** Markdown editor with `{{snake_case}}` variable autocomplete chips (`+ Insert Variable`).
- **Variable Schema Panel:** Auto-detected variables populate typed input configuration rows:

| Variable Key | Label | Input Type | Example Value (MetroExec) |
| :--- | :--- | :--- | :--- |
| `{{trip_code}}` | Trip Reference Code | `STRING` | `MX-1001` |
| `{{pickup_location}}` | Pickup Location | `ADDRESS` | `JFK International Airport, Terminal 4 Arrivals` |
| `{{dropoff_location}}` | Drop-off Location | `ADDRESS` | `The Plaza Hotel, 768 5th Ave, New York, NY` |
| `{{pickup_datetime}}` | Scheduled Pickup | `DATE` | `2026-12-24 14:30 EST` |
| `{{fare_amount}}` | Agreed Escrowed Fare | `CURRENCY` | `$260.00` |
| `{{wait_time_rate}}` | Extra Wait-Time Rate | `STRING` | `$1.50/min after 15-min grace period` |
| `{{cancellation_window_hours}}` | Free Cancel Window (hrs) | `NUMBER` | `2` |
| `{{late_cancel_fee_percent}}` | Late Cancel Kill Fee (%) | `NUMBER` | `25` |
| `{{no_show_fee_percent}}` | Passenger No-Show Payout (%) | `NUMBER` | `50` |

- **Right Pane — Live Contract Preview:** Renders boilerplate in real time with example values highlighted in indigo pills.
- **Immutability & Versioning Rule:** Editing a published template increments `versionNumber` (`v1 → v2`) and never mutates active contracts. Sending a contract persists an immutable `ContractSnapshot` (`renderedBodyMarkdown`, `placeholderValuesJson`, `evidentiaryChecklistJson`, `financialTermsJson`, `sha256Hash`).

### Typed Evidentiary Requirements UX

| Evidence Type | Driver Capture UX | Automated Metadata & Soft Validation | Vendor / Arbiter Review UX |
| :--- | :--- | :--- | :--- |
| **`PHOTO`** | Drag-and-drop / mobile camera capture (JPG/PNG/WEBP, max 10MB) + caption | Magic-byte check, SHA-256 hash, cross-contract duplicate scan, EXIF timestamp & dimensions | Lightbox viewer, `v1` vs `v2` revision toggle, metadata & integrity flag strip |
| **`GPS_TIMESTAMP`** | One-tap **"Capture Current Location"** (`navigator.geolocation`) + dev demo preset coords button | Records `lat`, `lng`, accuracy (m), server UTC timestamp; Haversine distance & schedule delta → advisory pill | Coordinate card + proximity & timing badge (green/amber/red) |
| **`SIGNATURE_PIN`** | Toggleable tab: **(A) Enter 6-digit Passenger PIN** OR **(B) On-Screen Signature Canvas** + passenger name | Constant-time scrypt check against trip's hashed PIN (max 5 attempts) or canvas PNG hash + timestamp | Green **"PIN Verified"** badge or rendered signature image + timestamp |
| **`RECEIPT_DOCUMENT`** | File picker for PDF/images (toll receipts, parking tickets, FBO manifests) | Magic-byte check, MIME/size validation, SHA-256 hash, duplicate scan, server UTC timestamp | Sandboxed download / preview drawer + integrity metadata |
| **`ATTESTATION`** | Structured checklist statement with mandatory confirmation checkbox + optional notes | Logs exact attested statement, driver user ID, server UTC timestamp | Signed statement card with attestation check & driver notes |

> **Soft vs. Hard Validation Principle:** Missing required artifacts, spoofed file types, or an invalid PIN (without fallback) are **hard blocks** before submission. GPS drift or minor schedule lateness are **advisory signals** (amber warning pills) evaluated by humans—never silent brittle rejections.

---

## 5. Dual-Party Acceptance & Dispute Policy

### Phase 1: Driver Submission & Completion Attestation (Party 1)
- Sticky progress bar displays `Evidence Progress: X / Y Required Items`.
- Primary CTA **"Submit Evidence & Attest Completion"** remains disabled until 100% of `isRequired: true` items have valid artifacts.
- Attestation modal summarizes uploaded items, hashes, and payout amount; Driver certifies authenticity.
- Persists `DualPartyAcceptance(partyRole: "CONTRACTOR")`, computes `evidenceBundleHash`, transitions to `EVIDENCE_SUBMITTED`, and starts `reviewDeadlineAt = now + reviewWindowHours` (default **48 hours**).

### Phase 2: Vendor Item-by-Item Review (Party 2)
- Vendors **cannot** issue a vague blanket rejection. Each required item must be explicitly adjudicated:
  - **`APPROVED`**: One-click approval; emerald card highlight.
  - **`REVISION_REQUESTED` / Flagged**: Requires a structured reason code (`BLURRY_OR_UNREADABLE`, `WRONG_LOCATION_OR_TIME`, `MISSING_VERIFICATION`, `SCOPE_NOT_MET`, `SUSPECTED_FRAUD`, `OTHER`), specific explanation (`>= 20` chars), and intent (`REQUEST_REVISION` or `ESCALATE_DISPUTE`).
- **"Accept Fulfillment & Release Escrow"** enables **only** when Party 1 attestation exists, all required items are `APPROVED`, and zero items are flagged.

### Phase 3: Revision Loop vs. Formal Dispute Escalation

| Scenario | Limit / Trigger | UX & Timer Behavior |
| :--- | :--- | :--- |
| **Revision Request (`REVISION_REQUESTED`)** | Max **2 revision rounds** per contract (configurable up to 3) | Pauses Vendor Review SLA timer. Only flagged items reopen for upload (`v2`); `v1` stays archived. Re-attestation starts a fresh 24-hour review window. |
| **Driver Contests Flag** | Any flagged item | Driver clicks **"Disagree & Escalate to Arbiter"** → enters `DISPUTED`. |
| **Exhausted Revisions** | Vendor flags after max rounds | "Request Revision" disabled; Vendor must **Approve** or **Open Formal Dispute**. |
| **Formal Dispute (`DISPUTED`)** | Either party escalates | Funds freeze in `ESCROW_HOLDING`; SLA auto-release cancels (`reviewDeadlineAt = null`); Dispute Workspace Tab unlocks for statements + supplemental docs. |

### Phase 4: SLA Timeout & Anti-Hostage Protections
- Configurable review window (`24h`, `48h` default, `72h` max—never infinite).
- Persistent header countdown pill (`Review SLA: 41h 18m remaining — Auto-releases to Driver if no action`).
- In-app reminders at 50% elapsed (`24h` left) and `6h` remaining.
- Once `now >= reviewDeadlineAt` in `EVIDENCE_SUBMITTED` with zero open disputes, the SLA worker transitions to `COMPLETED_RELEASED` (`releaseReason: AUTO_RELEASE_TIMEOUT`) and settles 100% to Driver.
- Dev/demo mode includes a **"Demo Tools: Simulate SLA Expiry (+48h)"** trigger on `EVIDENCE_SUBMITTED` contracts.

---

## 6. Screen Inventory & Information Architecture

### Visual Language (Tailwind CSS)
- Clean fintech aesthetic: `slate-50` canvas, elevated white cards (`border-slate-200`), deep `slate-900` top nav, `font-mono tabular-nums` for currency, GPS coordinates, timestamps, and hashes.
- Semantic status badges: **Emerald** (`ACTIVE_FUNDED`, `APPROVED`, `COMPLETED_RELEASED`), **Amber** (`AWAITING_FUNDING`, `REVISION_REQUESTED`, `SLA < 12h`), **Rose** (`DISPUTED`, `FLAGGED`), **Indigo** (`DRAFT`, `PENDING_CONTRACTOR_SIGNATURE`).

### Next.js App Router Route Map

#### Public, Auth & Demo Shell
| Route | Screen | Key Components |
| :--- | :--- | :--- |
| `/` | Landing & Demo Launcher | Bilateral trust value-prop hero, 6-step interactive flow diagram, **"Launch MetroExec Demo"** quick-login cards (Vendor, Driver, Arbiter). |
| `/login`, `/register` | Authentication | Email/password forms, role selection, session redirect. |
| `/connect/[inviteCode]` | Vendor Invite Acceptance | Verified Vendor brand card, invite code validation, driver profile/vehicle form, **"Accept Connection"** CTA. |
| *(Global Shell)* | Top Nav + Dev Switcher | Role-scoped navigation, Notification Bell drawer, dev-only **Demo Persona Switcher Pill** (Sarah, Marcus, Elena, Devon). |

#### Vendor Portal (`/vendor/*`)
| Route | Screen | Key Components |
| :--- | :--- | :--- |
| `/vendor` | Vendor Operations Dashboard | 4 KPI cards (`Available Funding`, `Locked in Escrow`, `Awaiting My Review`, `Active Disputes`), Action Required Queue with SLA countdowns, filterable Contracts table. |
| `/vendor/templates` | Template Library | Versioned template cards with variable count, evidence rule count, usage count, **"New Template"** CTA. |
| `/vendor/templates/new` & `[id]` | Split-Pane Template & Checklist Studio | Left: Markdown editor + `{{variable}}` palette + Variable Schema table. Right: Live rendered preview. Bottom: Reorderable **Evidentiary Checklist Builder** + SLA selector. |
| `/vendor/drivers` | Connected Driver Roster | Invite Link/Code copy card (`METRO-VIP-2026`), connected driver roster table (vehicle, trips, total paid, status). |
| `/vendor/contracts/new` | Contract Creation Wizard | Step 1: Select Template & Connected Driver. Step 2: Fill dynamic `{{variables}}` + Fare/Escrow amount. Step 3: Preview frozen snapshot & checklist → **"Send for Signature"**. |
| `/vendor/wallet` | Escrow & Funding Ledger | Simulated funding balance + **"Add Demo Funds (`+$1,000`)"** button, Total Locked in Escrow, full double-entry ledger history. |

#### Driver Portal (`/driver/*`)
| Route | Screen | Key Components |
| :--- | :--- | :--- |
| `/driver` | Driver Home Dashboard | 3 KPI cards (`Available Payout Balance`, `Guaranteed in Escrow`, `Pending Review`), Active Trip Cards with clear lock/action banners. |
| `/driver/connect` | Connect to Vendor | Invite code input, list of connected vendors and active contracts. |
| `/driver/trips` | My Contracts & Trips | Status tabs (`Action Needed`, `Funded / Active`, `Under Review`, `Disputed`, `Completed`). |
| `/driver/payouts` | Driver Earnings & Payouts | Payable balance card, simulated withdrawal action, itemized payout history + Settlement Receipts. |

#### Shared Contract Workspace (`/contracts/[id]`)
- **Sticky Contract Header:** Trip code & route, Status Badge, **Escrow Vault Pill** (`$260.00 LOCKED`), Live **SLA Countdown Pill**, Primary Role-Specific Action CTA.
- **Tab 1 — Evidentiary Checklist & Review:** Role-adaptive vertical checklist (Driver uploaders / GPS / PIN / Attestation Bar vs. Vendor Boarding PIN box / artifact lightbox / integrity badges / item-level Approve-Flag / Release Bar).
- **Tab 2 — Contract Agreement:** Frozen `ContractSnapshot` document, `sha256Hash` badge, structured Terms Grid, dual-party digital signature timestamps.
- **Tab 3 — Escrow & Ledger:** Fund flow visual (`Vendor → Escrow Vault → Driver Payout + Platform Fee`), balanced double-entry journal table, Settlement Receipt download.
- **Tab 4 — Dispute & Resolution:** Vendor Claim vs. Driver Rebuttal side-by-side, supplemental attachments, Arbiter Ruling Banner.
- **Tab 5 — Tamper-Evident Audit Log:** Chronological hash-chained event stream with one-click **"Verify Cryptographic Chain & File Hashes"** badge.

#### Platform Arbiter Portal (`/arbiter/*`)
| Route | Screen | Key Components |
| :--- | :--- | :--- |
| `/arbiter` | Dispute Adjudication Queue | Open disputes count, frozen escrow total, priority table sorted by dispute age. |
| `/arbiter/disputes/[id]` | Arbiter Adjudication Workbench | 3-column layout: **Left** = Frozen contract terms; **Center** = Full Evidence Vault (`v1`/`v2`, integrity flags, party statements); **Right** = **Binding Ruling Panel** (`FULL_RELEASE`, `SPLIT` with live sum validator, `FULL_REFUND`, mandatory rationale, execute CTA). |

---

## 7. MVP Seed Data Scenario (`prisma/seed.ts`)

### Pre-Seeded Accounts
| Persona | Name | Email | Demo Password | Initial State |
| :--- | :--- | :--- | :--- | :--- |
| **Vendor Admin** | Sarah Chen (MetroExec Travel) | `sarah@metroexec.com` | `demo1234` | Simulated Funding Balance: `$5,000.00` · Invite Code: `METRO-VIP-2026` |
| **Driver 1** | Marcus Vance | `marcus@driver.test` | `demo1234` | Payout Balance: `$840.00` · 2025 Mercedes-Benz S580 · Connected |
| **Driver 2** | Elena Rostova | `elena@driver.test` | `demo1234` | Payout Balance: `$310.00` · 2025 Cadillac Escalade ESV · Connected |
| **Platform Arbiter** | Devon Park | `arbiter@trustescrow.test` | `demo1234` | TrustEscrow Dispute Resolution Desk |

### Pre-Seeded Contracts (6 Live Lifecycle Snapshots)

| Contract # | Route & Driver | Escrowed Fare | Initial Status | Reviewer Test Purpose |
| :--- | :--- | :---: | :--- | :--- |
| **`MX-1001`** | JFK Terminal 4 → The Plaza Hotel *(Marcus Vance)* | `$260.00` | `PENDING_CONTRACTOR_SIGNATURE` | **Full E2E Walkthrough:** Sign as Marcus → fund as Sarah → capture evidence → dual-party release. |
| **`MX-1002`** | LGA Terminal B → 30 Hudson Yards *(Marcus Vance)* | `$195.00` | `ACTIVE_FUNDED` | **Evidence Capture Test:** Escrow locked (Boarding PIN: `482917`). Upload all 4 proofs & attest as Marcus. |
| **`MX-1003`** | EWR Private FBO → Greenwich, CT *(Elena Rostova)* | `$320.00` | `EVIDENCE_SUBMITTED` | **Vendor Review & SLA Timeout Test:** Approve item-by-item as Sarah—or trigger **"Simulate SLA Expiry"**. |
| **`MX-1004`** | Midtown Manhattan → JFK T8 *(Marcus Vance)* | `$180.00` | `REVISION_REQUESTED` | **Revision Loop Test (Round 1/2):** Item #3 flagged blurry; upload `v2` & re-attest as Marcus. |
| **`MX-1005`** | Teterboro FBO → 14 Wall Street *(Elena Rostova)* | `$290.00` | `DISPUTED` | **Arbiter Adjudication Test:** 28-min late pickup vs FBO security hold; execute split/full ruling as Devon. |
| **`MX-1006`** | JFK Terminal 1 → SoHo Grand Hotel *(Marcus Vance)* | `$210.00` | `COMPLETED_RELEASED` | **Completed Reference:** Settled double-entry ledger, verified PIN, Settlement Receipt, intact hash chain. |
