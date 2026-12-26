# CODEX_TASK.md

## Mission

Implement the complete initial MVP specified in `docs/requirements.md`.

The repository may initially contain only documentation. Select a maintainable TypeScript-based architecture that satisfies the requirements for:

- an iPhone home-screen PWA
- Cloudflare-hosted frontend and API
- Cloudflare Workers
- Cloudflare D1
- Web Push
- Cloudflare Cron Triggers
- Cloudflare Access protection
- local development and automated testing

## Authority of the specification

`docs/requirements.md` is the product source of truth.

When a detail is not explicitly specified, choose one clear behavior that:

1. does not conflict with the requirements,
2. is simple and predictable for a single user,
3. is maintainable,
4. is safe,
5. is documented in `docs/implementation-decisions.md`.

Do not stop for routine technical decisions. Ask only when an external account action, secret, payment, irreversible production action, or genuinely contradictory requirement blocks progress.

## Required implementation scope

Implement every required item in `docs/requirements.md`, including:

- home screen with app title, upcoming-within-48-hours list, list navigation, diagnostics navigation, and fixed add button
- centered add-reminder modal with darkened background
- title, description, date, and time inputs
- reminder list ordered by scheduled time
- reminder detail, edit, delete, and completion flows
- notification-schedule generation exactly as specified
- early-morning notification behavior exactly as specified
- duplicate notification-time consolidation
- exclusion of already-past candidates
- notification failure termination and expiry behavior
- notification diagnostics and test notification
- PWA manifest, service worker, icons, safe-area handling, and notification-click routing
- Worker API
- D1 schema and migrations
- scheduled notification processing suitable for Cron Triggers
- Cloudflare Access deployment guidance
- automated tests and CI
- Cloudflare deployment documentation

## Local usability

The project must be runnable locally without real production Cloudflare credentials.

Use safe local development substitutes where necessary, but do not leave production paths stubbed. Provide clear commands for:

- install
- local development
- D1 local migration
- lint
- type checking
- unit tests
- integration/API tests
- E2E tests
- production build

## Git workflow

- Create and work on branch `codex/initial-reminder-mvp`.
- Commit in logical feature-sized units, not one giant final commit.
- Do not commit directly to `main` during implementation.
- After all quality gates pass, push the feature branch.
- Merge it into `main` with a normal merge commit.
- Push `main`.
- Do not delete the feature branch.
- Never force push or rewrite history.

## Definition of done

Do not report completion unless:

- all required screens and flows are implemented
- all required notification rules are implemented and tested
- no major required feature is a placeholder or TODO
- lint passes
- type checking passes
- unit tests pass
- API/integration tests pass
- core E2E tests pass
- production build passes
- local smoke-test instructions are verified as far as the environment permits
- Cloudflare setup and deployment documentation is complete
- the feature branch and `main` have been pushed successfully

If production deployment cannot be completed because account access, secrets, or Cloudflare resource creation is unavailable, finish everything else and report only the exact remaining manual steps.
