# sample-node-project

> Maintainer-first operating manual for Claude Code. Prioritize conservative, reviewable, evidence-backed changes.

## Repository Purpose

This repository appears to be a test-harness fixture primarily in TypeScript whose primary value is exercising repository-analysis behavior across realistic project signals rather than delivering a standalone product. Key codebase areas include Core Runtime, Service or API Boundary, and Data and Migration Layer. Runtime entrypoint signals center on `src/server.ts` and `src/index.ts`. Even when metadata references analysis tooling, this scanned repository appears to be the target fixture, not the analyzer implementation itself.

Repository kind: `test-harness`
Architectural confidence: `high`
Runtime shape: `backend service with data/migration layer with test harness`

## Codebase Focus

Control flow appears to start from `src/server.ts` and `src/index.ts`, then fan out into Core Runtime and Service or API Boundary. Supporting layers include Data and Migration Layer (schema, migration, or persistence paths that can carry higher change risk) and Verification Harness (automated tests and fixtures validating behavior and guardrails). Operationally, the repository includes migration-sensitive paths that should be edited conservatively, CI validation gates tied to contributor workflow, and explicit contributor guidance. The codebase shape suggests it is intentionally broad in repository signals (code, tests, docs, CI, risky paths) to evaluate tooling behavior. Peripheral but relevant areas include CI and Collaboration Signals.

Likely entrypoints: `src/server.ts`, `src/index.ts`

Edit-focus areas: Core Runtime, Service or API Boundary, Data and Migration Layer, Verification Harness.

Repository scale: `small`.
Read strategy: Repository classified as small; full reading is feasible, so all meaningful text files are selected for direct analysis (14 files, 14 chunk slices).

This appears to be a fixture/example target; preserve signal coverage across code, tests, docs, and CI when editing.

## Operating Rules

- Preserve existing behavior unless the task explicitly requests behavior change.
- Use repository evidence before assumptions; call out uncertainty explicitly.
- Keep diffs tight and reviewable; avoid broad refactors unless requested.
- Match validation depth to change risk and changed paths.
- Stop and request maintainer confirmation when intent or impact is ambiguous.
- Never write API keys into generated outputs, logs, examples, tests, or reports.

Read first for context:

- `README.md`
- `CONTRIBUTING.md`
- `src/index.ts`
- `package.json`

## Trust Semantics

Treat categories differently: observed facts are strongest; inferred conclusions are provisional; maintainer confirmations are blocking unknowns; AI uncertainty notes are model-specific caveats; review notes are non-blocking follow-ups.

### Observed Facts

- Description declared as: A sample Node.js project for testing RepoPilot analysis
- Primary language by scanned file share: TypeScript.
- Package manager configured: npm.
- Test framework detected: vitest.
- Linting/formatting tool detected: ESLint.

### Inferred Conclusions

- Repository classified as "test-harness" with role "Test-target repository designed to validate tooling against realistic repository signals.".
- Codebase explanation synthesized with 4 major functional area(s) and 2 likely entrypoint(s).
- Branch strategy appears to be trunk-based development.
- CI branch filters do not by themselves define the repository default branch.
- Command risk distribution: 3 read-only vs 2 mutating/stateful.

### Maintainer Confirmations

- Default branch: Could not determine the default branch. What branch should PRs target?

### AI Uncertainty Notes

No AI uncertainty notes were recorded.

### General Review Notes

- Release process: No release process detected. How are new versions published?
- Is the repository kind classification "test-harness" correct?
- Are the identified risk areas complete, or are there additional high-risk paths?
- Are the CI trigger interpretations correct?

## Validation and Command Policy

Required validation commands:

- `npm run typecheck` - Type check
- `npm run lint` - Lint (ESLint)
- `npm test` - Run vitest tests

Optional commands for higher confidence:

- `npm run build` - Build (npm scripts)

Command risk tiers:

### Read-only

Safe for routine verification.

- `npm test` - Run vitest tests
- `npm run lint` - Run ESLint
- `npm run typecheck` - Run type checking

### Workspace-write

Run only when artifacts or formatting changes are required.

- `npm run format` - Run Prettier
- `npm run build` - Build with npm scripts

### Stateful

Avoid by default in review-oriented tasks.

- None detected.

### Destructive/high-impact

Do not run without explicit maintainer confirmation.

- None detected.

## Risk and Escalation

High-risk paths (prefer minimal, well-scoped edits):

- `migrations` - Database migrations can be destructive and order-dependent
- `.github/workflows` - CI/CD changes affect the build pipeline for all contributors

CI context:

- GitHub Actions (`.github/workflows/ci.yml`): Runs on pushes and pull requests.

CI trigger branches inform validation scope only; they do not define the repository default branch.

Default branch signal is unavailable; require maintainer confirmation before branch-sensitive changes.

Stop and escalate when:

- Risky paths must change but intended behavior is unclear.
- A destructive/high-impact command appears necessary.
- Evidence conflicts across files or confidence remains low.

## Change Impact

### Core Runtime (src/, lib/, app/) (maintainer review advised)
Risk: high. Affected: All downstream consumers, API surface, Tests.
Mitigation: Run full test suite. Keep changes scoped. Verify imports and exports.

### Routes / API / Server (maintainer review advised)
Risk: high. Affected: Request handling, Response contracts, Middleware, Client consumers.
Mitigation: Verify endpoint contracts. Check request/response shapes. Test error paths.

### Migrations / Database Schema (maintainer review advised)
Risk: high. Affected: Data model, All queries, ORM models, Seed data.
Mitigation: Never edit existing migrations. Create new migrations only. Test rollback path.

### CI / Workflow Configuration (maintainer review advised)
Risk: medium. Affected: Build pipeline, Test automation, Deploy triggers.
Mitigation: Verify workflow syntax. Test in a branch before merging. Check trigger conditions.

### Configuration Files
Risk: medium. Affected: Build output, Linting rules, Development environment.
Mitigation: Validate config syntax. Run build after changes. Check for downstream effects.


## Agent Edit Strategy

### Documentation-only edits

Read first:
- `README.md`
- `CONTRIBUTING.md`

Guidance:
- Verify Markdown rendering and link validity.
- Preserve existing heading hierarchy.
- Do not alter code examples without verifying they still run.
- Keep tone consistent with existing documentation.

Validation:
- `npm run lint`

Escalate when:
- Changing documented API contracts
- Removing sections other contributors reference

### Core source changes

Read first:
- `src/index.ts`

Guidance:
- Read existing module before modifying.
- Keep changes scoped to the requested behavior.
- Run full test suite before considering done.
- Avoid changing public API signatures without maintainer confirmation.
- Prefer extending over modifying when adding functionality.

Validation:
- `npm test`
- `npx vitest run`
- `npm run lint`

Escalate when:
- Public API changes
- Breaking changes
- Cross-module refactors

### Route or server changes

Read first:
- `src/server.ts`

Guidance:
- Verify request/response contracts are preserved.
- Check middleware chain effects.
- Test error handling paths.
- Do not change authentication/authorization logic without explicit approval.

Validation:
- `npm test`
- `npx vitest run`

Escalate when:
- Auth changes
- New endpoints affecting public API
- Middleware reordering

### Migration or schema changes

Read first:
- `migrations/001_init.sql`

Guidance:
- Never modify existing migration files.
- Always create new migration files.
- Test both up and down migrations.
- Verify no data loss in migration path.
- Coordinate with maintainer on deployment timing.

Validation:
- `Run migration in test environment`

Escalate when:
- Any destructive schema change
- Column removals
- Table drops

---
_Generated by [RepoPilot OSS](https://github.com/repopilot/repopilot-oss) v1.0.0 for Claude Code on 2026-03-30._
_Review this file and update any repository-specific policy that static analysis cannot infer._

