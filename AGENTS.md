# AGENTS.md

## Project goal

Build the initial production-ready MVP defined in `docs/requirements.md`.

## Required reading

Before changing code, read:

1. `docs/requirements.md`
2. `CODEX_TASK.md`
3. `docs/implementation-decisions.md` if it already exists

## Working rules

- Work from `main` on the feature branch specified in `CODEX_TASK.md`.
- Do not implement directly on `main`.
- Make logical, feature-sized commits.
- Keep UI, domain logic, persistence, and notification scheduling clearly separated.
- Add or update automated tests for every behavior change.
- Use `Asia/Tokyo` consistently for product behavior.
- Store persisted datetimes in a consistent format and document the conversion policy.
- Record material implementation decisions in `docs/implementation-decisions.md`.
- Do not silently omit required functionality.
- Do not mark placeholders, stubs, mock-only flows, or unresolved TODOs as complete.

## Quality gates

Before reporting completion, run and pass all available:

- lint
- TypeScript type checking
- unit tests
- API/integration tests
- E2E tests for core user flows
- production build
- local smoke test

Fix failures and rerun checks until they pass.

## Git delivery

After all quality gates pass:

1. Push the feature branch to `origin`.
2. Merge it into `main` with a normal merge commit.
3. Push `main` to `origin`.
4. Keep the feature branch on GitHub.

## Prohibited operations

Never perform:

- force push
- history rewriting
- `git reset --hard`
- `git clean`
- deleting branches or tags
- committing `.env` files, tokens, private keys, real VAPID secrets, Cloudflare API tokens, or account-specific secrets
- weakening or deleting tests only to make checks pass
- fabricating Cloudflare account IDs, D1 IDs, deployment URLs, secrets, or deployment success

## Cloudflare boundary

Prepare all source code, migrations, configuration templates, scripts, and documentation required for deployment.

Do not claim production deployment succeeded unless it was actually performed and verified. Clearly report every manual Cloudflare step still required.

## Completion report

Report:

- feature branch name
- commit list
- implemented screens and features
- test/build commands and results
- known limitations
- implementation decisions
- required manual Cloudflare setup
- feature-branch push result
- merge result
- `main` push result
