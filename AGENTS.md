# Repository Guidelines

## Project Structure & Module Organization
This repository is a `pnpm` monorepo with two apps under `apps/`. `apps/api` contains the NestJS backend, SQLite access, and browser automation flows. Tests live in `apps/api/test`. `apps/web` contains the Vue 3 admin UI built with Vite; use `src/components`, `src/views`, `src/router`, `src/stores`, and `src/lib` for shared client code. Keep generated outputs like `apps/web/dist`, `apps/api/artifacts`, and `apps/api/.profiles` out of review unless the change is explicitly about them.

## Build, Test, and Development Commands
- `pnpm install`: install workspace dependencies.
- `pnpm dev`: start the NestJS API in watch mode on the backend app.
- `pnpm web:dev`: run the Vite admin UI locally.
- `pnpm build`: build the API bundle.
- `pnpm web:build`: build the UI bundle.
- `pnpm typecheck`: run backend TypeScript checks.
- `pnpm test`: run API unit tests with Jest.
- `pnpm test:e2e`: run API end-to-end tests with Jest.
- `pnpm prisma:migrate`: initialize or migrate the local SQLite database as documented in `README.md`.

## Coding Style & Naming Conventions
Use TypeScript throughout. Follow the existing style: 2-space indentation, double quotes, semicolons, and trailing commas where valid. Keep NestJS files feature-scoped and named by role, for example `jobs.service.ts`, `jobs.controller.ts`, `create-job.dto.ts`. Vue SFC components use PascalCase, while view files follow route-oriented names such as `JobsPage.vue` or `AdminLayout.vue`. Reuse helpers from `src/lib` or `src/common` before adding new abstractions.

## Testing Guidelines
Add or update Jest coverage for backend behavior changes. Unit tests use `apps/api/test/*.spec.ts`; end-to-end tests use `*.e2e-spec.ts`. Prefer targeted specs alongside the changed feature, for example `jobs.claim.spec.ts` for job-claim logic. Run `pnpm test` before opening a PR and `pnpm test:e2e` when routes, auth, or persistence behavior changes.

## Commit & Pull Request Guidelines
Recent history mixes terse commits with intent-first messages, but contributors should prefer the repository's Lore-style format: a short why-focused subject plus optional trailers such as `Constraint:`, `Rejected:`, `Confidence:`, and `Tested:`. Keep commits narrow and reversible. PRs should include a short summary, affected app(s), verification commands run, linked issues, and screenshots for UI changes. Call out config, schema, or automation-flow changes explicitly.

## Security & Configuration Tips
This codebase automates browser flows. Test only against systems you control or are authorized to use. Do not commit secrets, local database files, browser profiles, or captured automation artifacts. Document any new environment variables in `README.md`.
