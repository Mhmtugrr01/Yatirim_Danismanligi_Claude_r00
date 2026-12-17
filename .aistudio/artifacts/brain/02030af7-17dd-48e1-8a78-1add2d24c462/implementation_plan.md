# OLYMPUS Breakout Ledger Isolation, Cockpit Provenance & Live Terminal Audit Plan

This plan resolves the scan-aborting `FATAL IMMUTABILITY VIOLATION` error while preserving immutable historical records, and adds full end-to-end auditability so every opportunity in the Market Cockpit and Live Terminal exposes its exact scan ID, live exchange API source, closed candle timestamp, and breakout ledger proof.

## User Review & Critical Decisions

> [!IMPORTANT] All three architectural decisions below have been confirmed through your Phase 1 selections and preserve OLYMPUS core signal criteria (Section 4) and immutable event-sourced ledger guarantees (Section 11) without introducing any mock or static data.

- **Confirmed Decision 1 (Terminal Ledger Isolation)**: Keep existing `FAILED`, `FAKEOUT_REJECTED`, and `MATURE` breakout ledger records strictly immutable. Isolate genuinely new breakouts occurring on newer closed candles into distinct epoch-scoped events, and isolate per-line persistence errors so a single collision never aborts the full-universe scan.
- **Confirmed Decision 2 (Cockpit Provenance & Live API Audit)**: Keep SQLite persistence for active/pending signals while displaying a Scan Provenance Status Banner in the Market Cockpit and live source/ledger proof directly on opportunity cards and the inspection drawer (`scanId`, source API, closed candle timestamp, and `break_event_ledger` event ID).
- **Confirmed Decision 3 (Live Terminal Rich Telemetry)**: Buffer recent scan telemetry server-side for instant replay on SSE connect, emit stage-by-stage candidate funnel summaries, and render structured opportunity proof cards instead of raw JSON dumps.

---

## 1. Overview & Core Concept

- **What It Does**: Eliminates the scan crash caused by terminal breakout event ID collisions, links every displayed opportunity to verifiable live market data and database evidence, and upgrades the Live Terminal into an auditable real-time mission log.
- **Target Audience / Persona**: Quantitative traders and system operators monitoring OLYMPUS multi-asset swing scans who need to verify that every signal comes from live exchange feeds rather than stale or synthetic records.
- **Key Value**: Full-universe scans complete reliably without halting on historical failed breakouts, stale database records are immediately distinguishable from the latest live scan, and every signal can be traced back to its exact closed candle and exchange source in one glance.

---

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Market Cockpit Provenance Check**: Upon opening the Market Cockpit, the operator sees a compact Scan Provenance Banner directly above the opportunity grid showing the latest scan attempt status (completed vs. failed with exact error), latest verified `scanId`, completion timestamp, and a clear breakdown of how many cards originated from the latest scan versus carried-over SQLite ledger records.
  2. **Card & Drawer Forensic Verification**: Each opportunity card includes a quiet, unboxed provenance strip showing the live data provider (e.g., Binance Spot Klines or Yahoo Finance Chart), last closed candle timestamp, `scanId`, and breakout `eventId` prefix; opening the 5-Layer Inspection Drawer reveals the full provenance record and verification timestamps.
  3. **Live Terminal Inspection & Replay**: Switching to or refreshing the Live Terminal immediately replays the latest scan's buffered telemetry stream. During and after a scan, approved opportunities render as structured Opportunity Proof Cards (direction, timeframe, score, entry zone, stop, T1/T2/T3, T2 remaining potential %, T2 R:R, source exchange, closed candle time, and `eventId`) alongside a monotonic Funnel Summary block showing exact pass/reject counts across every stage, with raw payload available only behind an optional toggle.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Retains the existing dark institutional quantitative terminal palette (`#07080c` canvas, `#0e111a` card surfaces, `#1e2330` hairline borders, `#fbbf24` amber primary accent, `#34d399` emerald bullish/pass, `#fb7185` rose bearish/error) with strict surgical isolation — no unrelated screens are restyled.
  - *Typography & Tabular Discipline*: Uses the existing monospace telemetry style with `tabular-nums` alignment across all prices, R:R ratios, percentages, timestamps, and funnel counts.
  - *Metadata & Surface Restraint*: Provenance metadata uses clean inline typographic separators (`·`) and subtle 1px surface containers without decorative pulsing dots or cluttered nested pill clusters.
- **Interactive Feedback & States**:
  - *Loading / Empty*: Terminal displays replay history immediately on connect or a clear prompt when no scan has run since boot.
  - *Error Visibility*: If the latest scan attempt fails, both the Live Terminal error card and the Cockpit Scan Provenance Banner surface the failure state and exact error message so stale SQLite records are never mistaken for fresh scan output.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Epoch Isolation vs. Skipping or Purging Terminal Breakouts**
  - *Chosen Approach*: Keep `FAILED` / `FAKEOUT_REJECTED` / `MATURE` rows in the breakout ledger permanently immutable. Before persisting a breakout evaluation, check whether an identical `eventId` already exists in a terminal state: if the current closed candle is not newer than the terminal record's last update, return the terminal record untouched (rejecting it cleanly at the `TOUCH_ARMED` stage); if a genuinely newer closed candle breaks out after the terminal event's timestamp, derive a deterministic epoch-isolated `firstTouchTime` / `eventId` strictly anchored to the new candle's timestamp.
  - *Why*: Preserves Section 11 historical quarantine guarantees while allowing legitimate subsequent breakouts on newer candles to be tracked independently without overwriting history.
  - *Alternatives Considered*: Purging `FAILED` rows (violates ledger immutability) or permanently skipping the envelope line (blocks valid future breakouts after a prior fakeout/failure).
- **Decision 2: Provenance Transparency on Cockpit Cards vs. Hiding Historical Signals**
  - *Chosen Approach*: Keep active/pending SQLite signals accessible in the Cockpit while attaching explicit `scanId`, `scanCompletedAt`, `dataSourceProvider`, `lastClosedCandleTime`, and `breakoutEventId` metadata to every newly generated/upgraded signal, and surfacing latest scan run status in a Cockpit Provenance Banner.
  - *Why*: Lets the user immediately distinguish whether the 33 displayed opportunities came from a live scan just completed or from earlier persisted ledger sessions, while preserving live position tracking across restarts.
  - *Alternatives Considered*: Hiding all prior SQLite signals on failed scans or dropping persisted signals from the Cockpit (would obscure ongoing active/pending trade management).
- **Decision 3: Server-Side Telemetry Ring Buffer vs. Client-Only State**
  - *Chosen Approach*: Maintain a bounded in-memory ring buffer of recent scan events and latest scan attempt status in the scanner service, replaying buffered events automatically when an SSE client connects.
  - *Why*: Prevents blank terminal screens on page reload or tab navigation while adding negligible memory overhead.
  - *Alternatives Considered*: Persisting every verbose progress log row into SQLite (unnecessary disk I/O for thousands of per-asset progress ticks).

---

## 4. Technical Architecture & Data Strategy

### Architecture & Data Flow Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                         LIVE EXCHANGE & MARKET APIs                        │
│        Binance Klines (Crypto)  ·  Yahoo Finance Chart (Stocks/BIST/Gold)  │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      │ Real Closed Candles + Provider Meta
                                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                     CANONICAL SCAN & LEDGER PIPELINE                       │
│                                                                            │
│  ┌──────────────────────────────────┐    ┌──────────────────────────────┐  │
│  │ Breakout State Evaluator         │◄──►│ Breakout Event Ledger        │  │
│  │ - Same candle + terminal -> keep │    │ (Immutable Terminal States:  │  │
│  │ - Newer candle + terminal ->     │    │  FAILED / FAKEOUT / MATURE)  │  │
│  │   epoch-isolated eventId         │    └──────────────────────────────┘  │
│  │ - Per-line try/catch isolation   │                                      │
│  └────────────────┬─────────────────┘                                      │
│                   │ Qualified Candidates + Provenance Metadata             │
│                   ▼                                                        │
│  ┌──────────────────────────────────┐    ┌──────────────────────────────┐  │
│  │ Signal Event Ledger & Scan Proof │───►│ Telemetry Ring Buffer & SSE  │  │
│  │ - scanId, scanCompletedAt        │    │ - Replay buffer on connect   │  │
│  │ - dataSourceProvider             │    │ - Funnel stage counts event  │  │
│  │ - lastClosedCandleTime, eventId  │    │ - Structured Opp Proof event │  │
│  └────────────────┬─────────────────┘    └──────────────┬───────────────┘  │
└───────────────────┼─────────────────────────────────────┼──────────────────┘
                    │ /api/scan/latest                    │ /api/scan/stream
                    ▼                                     ▼
┌───────────────────────────────────────┐  ┌─────────────────────────────────┐
│            MARKET COCKPIT             │  │          LIVE TERMINAL          │
│ - Scan Provenance Banner (last run    │  │ - Auto-replayed scan history    │
│   status, scanId, live vs archive)    │  │ - Monotonic Funnel Summary card │
│ - Opportunity Cards (live API source, │  │ - Structured Opportunity Proof  │
│   closed candle time, scanId, eventId)│  │   cards + optional raw toggle   │
│ - 5-Layer Inspection Drawer audit tab │  │ - Highlighted error diagnostics │
└───────────────────────────────────────┘  └─────────────────────────────────┘
```

### Data Model & State

- **Breakout Ledger Safeguard**:
  - `getBreakEventById(eventId)` checks existing state before `insertBreakEventRecord`.
  - Terminal collisions on unchanged closed candles return the immutable terminal record cleanly; newer closed candles generate a distinct epoch timestamp strictly `> existing.lastUpdateTime` for deterministic `generateBreakEventId`.
  - Per-line error handling inside the pipeline records rejected stage diagnostics rather than aborting the scan loop.
- **Provenance Metadata on Signals (`SignalOpportunity`)**:
  - `provenance` object carrying `scanId`, `scanCompletedAt`, `dataSourceProvider` (actual exchange provider used per candle series), `lastClosedCandleTime` (ISO timestamp of the analyzed closed candle), `breakoutEventId`, `timeframeAnalyzed`, and `isFromLatestScan` (computed against the latest `canonical_scan_evidence` row).
  - Historical SQLite signals created before provenance tracking remain readable and are explicitly labeled as historical ledger records (`Kaynak: Önceki SQLite Oturumu`) without fabricated timestamps or fake sources.
- **Latest Scan Status & Telemetry State**:
  - Scanner service tracks `lastScanAttempt` (`status`: `IDLE` | `RUNNING` | `COMPLETED` | `FAILED`, `scanId`, `startedAt`, `completedAt`, `errorMessage`, `universeCount`, `qualifiedCount`) alongside the latest `canonical_scan_evidence` record.
  - Telemetry ring buffer stores up to 250 recent `ScanStreamEvent` items with optional structured `funnelSummary` and `opportunitySummary` payloads.

### Interactive Component & State Mapping

- **SSE Connect & Replay**: Opening or refreshing the app connects to `/api/scan/stream`, receives buffered historical events from the current/latest scan immediately, and stays synchronized with `isScanning` state.
- **Terminal Filtering & Inspection**: Users can filter terminal entries by agent or view structured opportunity proof cards and funnel conversion counts; clicking an expandable raw JSON toggle reveals the underlying event payload for manual verification.
- **Cockpit Audit Flow**: Users see the Scan Provenance Banner at the top of the Cockpit and can inspect per-card live API source, closed candle timestamp, `scanId`, and `eventId` directly on each card or inside the 5-Layer Inspection Drawer without breaking existing filtering (`curated` vs. `all_archive`, asset class filters) or Telegram/Oracle actions.
