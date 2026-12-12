# Merchant Globe — architecture and migration proposal

Status: design proposal for review, not implementation. Source audit baseline: main 36c806d70915086de68dbbb1f8e0405191373998 (PR #39); CI run 49027246521 succeeded. Existing economic version 0.9.1. No fresh tests executed during this audit.

## Existing assets and boundaries
- prototype/web-v0/game-core.js: Game / GameV091, 5 cities, 12 products, seeded RNG, supply/demand, prices, trade, routes, events, cargo/intel/transport, checkpoints. UMD-style exports and implicit Date.now fallback need explicit boundary treatment.
- realtime-core.js: RealtimeSession, explicit timestamp advancement, delayed travel, speed changes, offline recovery, action replay/checkpoints, daily/weekly ledger, save validation/restore. Do not collapse it into UI.
- realtime-app.js: browser DOM, clock, localStorage, rendering and session orchestration. Rebuild view/orchestration separately, retain validated behavior.
- save-system.js: separate classic replay format. Do not conflate with realtime save schema v1 / economy v0.9.1.
- trade-contracts.js: independent deterministic state transition; no actual runtime connection or transactional rewards yet. Preserve independent tests; integration later.
- growth-plan.js and trade/market decision, remote comparison, event context helpers: assess dependencies and port read-only queries/presentation separately.
- merchant-theme.css, realtime.css, local WebP/SVG art and mobile layout: reuse assets/styles where appropriate. Preserve original sources and rights checks. Sites builds remain legacy preview infrastructure.
- package.json runs 19 Node test files; simulation/ includes stress, concentration and payback diagnostics; retain classic, browser/mobile and Sites checks.

## Proposed minimal layout (same repository)
    prototype/             # preserved legacy implementation and CI
    apps/web/              # React + Vite, platform adapters, UI
    packages/game-core/    # TypeScript, rules, session, deterministic state
    packages/game-content/ # versioned city/product/route and balance definitions
    docs/                  # architecture, design, roadmap

Start with npm workspaces and a lockfile; choose exact compatible versions in the implementation PR. Avoid an empty mobile app, server, renderer, or monorepo tooling until needed. Capacitor can be added to the web app when validated. PixiJS is optional for map/animations; DOM-based React handles information-heavy UI.

## Dependency and behavioral contract
Client/application adapter -> game-core -> game-content. Core never imports React, PixiJS, DOM, browser storage, timers, or network. Clock/seed are supplied at boundaries; no ambient random/time in simulation. Keep existing PRNG algorithm, unsigned 32-bit behavior, seed hashing, draw ordering, rounding and event ordering. Preserve JS numeric behavior in the initial port; do not switch to a new currency representation or fixed-point arithmetic during parity work. Document exact rounding/tie rules and safe-integer limits before any C# port.

Proposed interface: create session with explicit seed, initial timestamp and economy version; advance(target timestamp, bounded work); dispatch a validated discriminated command at a timestamp; query a read-only player-facing view; export/restore a versioned save. API names are proposals; retain old semantics, including time advancement before a rejected action where applicable. No hidden remote market data in player-facing views. Mutations only through core commands; return structured results/errors. Keep IDs stable; use explicit content/economy/save/protocol versions and JSON-safe DTOs. Treat JSON import as untrusted and validate at runtime; TypeScript types alone are insufficient.

## Persistence and migration
Keep existing browser key merchant-globe.realtime.save.v0.9.1 and legacy v1/classic saves untouched. Use a separate new-client namespace while developing. Legacy import, if supported, is explicit and non-destructive; validate source version, replay/checkpoint parity and failure behavior before writing a separate destination. No automatic replay under changed economy. Save adapters handle I/O, core validates and serializes. Clock catch-up limits and pending recovery state must be preserved. Classic mode stays runnable independently.

## Verification gates
1. Capture legacy fixtures from pinned baseline (seed, timestamp, commands, results, normalized state, RNG/checkpoint, save). Preserve both rejected and accepted actions.
2. Compare TypeScript and legacy engines on the same fixtures, including market events, stale intel, freshness, mixed cargo, route modifiers, growth, price execution, exact arrival/tick boundaries, speed change and offline catch-up (including 365 days).
3. Check cash/cargo/ledger invariants, no hidden information leak, restore/replay equivalence, malformed saves and invalid commands. Add cross-language-friendly golden JSON fixtures. Preserve legacy simulation policies, seeds and thresholds; investigate differences, do not relax tests to pass.
4. Existing npm test/CI remains mandatory; new typecheck/build/Vitest and Playwright mobile/browser checks are additive. Verify 320/360/390/430 and desktop widths, iframe behavior, actual device checks when available.
5. No gameplay features or balance changes in a parity-only PR. No claim of release readiness from CI alone.

## Future Unity and 3D
React/PixiJS client is replaceable; portable data, rules, fixtures and assets are the durable work. Unity does not directly run the TypeScript core by default. Options: authoritative TypeScript server with a Unity client consuming a versioned API, or a C# port verified against golden fixtures for offline play. Neither is required now. Both require rebuilding Unity UI/rendering and input; save compatibility must be tested. For partial 3D evaluate Three.js/Babylon.js first against actual UX/performance needs. If online economy is introduced, server validates commands/rewards/state and handles idempotency, concurrency and synchronization. No premature server or engine abstraction.
