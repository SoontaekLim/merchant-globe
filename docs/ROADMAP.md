# Merchant Globe — development roadmap (proposal)

Baseline: v0.9.1, main 36c806d, PR #39. Foundation is a new workstream; do not confuse it with the existing Phase 2 contract design. Existing prototype remains playable throughout. Version labels below are milestones, not approved release numbers.

| Milestone | Scope | Exit criteria |
|---|---|---|
| F0 — foundation design | Repository audit, AGENTS.md, design/architecture/roadmap | Owner review; no runtime changes |
| F1 — scaffolding and parity harness | npm workspaces, minimal React/Vite app, TS core/content packages, baseline fixture runner and additive CI | Existing CI unchanged/pass; new build/typecheck/test pass; fixtures generated from pinned baseline |
| F2 — core migration | Game/GameV091 then RealtimeSession and read-only query helpers, save adapter | Same-seed/action/time outcomes and checkpoint/replay parity, long offline recovery, safe separate save slot |
| F3 — game UI migration | Approved Renaissance art, title, market/cargo/move/ledger/settings, mobile shell | Full trade loop and reset/save/restore, responsive and accessibility checks; no economic changes |
| F4 — progression and contracts | Existing independent delivery model integrated with atomic rewards/replay; design basic character progression and tutorial | Contract no-use parity, no duplicate rewards, economy simulations, player feedback; numerical tuning separate |
| F5 — company foundation | Founding unlock, first staff/warehouse or logistics feature in separately scoped PRs | New strategic choice, sustainable balance, tested persistence |
| F6 — map and mobile | PixiJS if justified, Capacitor Android/iOS builds, device tests; start mobile compatibility in F1–F3 | Real device UX and lifecycle checks; release separately approved |
| F7 — expansion | Deeper company management, online options, 3D experiments, Passport | Separate feasibility and gameplay decisions |

## First implementation ticket (F1)
Codex: start from approved foundation docs; inspect working tree and main, create dedicated branch/worktree. Add minimal npm workspace, React/Vite shell and TypeScript package structure, legacy golden fixture harness with explicit seed/time/commands, additive CI. Do not port all rules in F1 or alter any prototype source/fixtures/CI without a documented necessity. Keep existing commands runnable. Report changed files, actual test commands/results and blockers; submit PR for review, no direct merge or deploy. Gemini/Antigravity can review responsive shell after interface agreed; Claude can review deterministic parity and dependency boundaries before merge. No parallel changes to shared manifests or core interfaces.

Open risks: #20 concentration and cargo investment, #25 fun assessment, legacy save migration compatibility, actual Sites/device behavior, public asset licensing, exact package versions, eventual 3D/online approach. No new game balances or release dates are set here.
