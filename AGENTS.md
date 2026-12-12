# Merchant Globe — AI development rules

Applies to the repository unless a more specific instruction is present. Read README.md, docs/GAME_DESIGN.md, docs/ARCHITECTURE.md and docs/ROADMAP.md before changing production code. The current prototype's README and TRADE-CONTRACTS-v1.md define its actual behavior.

## Product and scope
- Global merchant economy/management RPG; meaningful trade choices and growth unlocks matter more than graphics or feature count.
- Approved direction: TypeScript + React + Vite; PixiJS as needed; Capacitor for mobile later. Keep core independent of rendering, browser APIs and platform storage. Unity / web 3D are future evaluation options, not current dependencies.
- Preserve v0.9.1 prototype, classic mode, Sites packages and existing saves. Do not silently change economy constants, currency, rounding, PRNG, event order, time scale, save versions or data identifiers.
- Do not introduce accounts, server infrastructure, 3D engines or new economic rules in the foundation migration without a separate approved scope.
- Clearly separate implemented behavior, approved direction, and proposed rules.

## Workflow
- One scoped issue/branch or worktree per task. Check main and active PRs before work. Do not overwrite another agent's work or commit directly to main.
- Codex: core, tests, integration; Antigravity/Gemini: UI and device checks; Claude: architecture/economy/review; ChatGPT: design and coordination. Assignments may change. The owner approves scope and merge.
- Keep existing CI and tests running. New tests must establish legacy parity before UI or new feature changes. Do not claim tests ran unless actually executed; report commands/results, untested paths, changed files and risks.
- No production Sites deploy, destructive save migration or public release without explicit approval.
- Never commit secrets, local player saves or unlicensed assets. Verify asset rights before public distribution.
