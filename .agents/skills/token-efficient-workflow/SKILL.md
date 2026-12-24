---
name: token-efficient-workflow
description: >-
  Context and token optimization workflow for Express/Drizzle backend tasks: narrow symbol
  search, sliced module reads, batched edits, and targeted tsx test verification.
---

# Token-Efficient Backend Workflow

Use this skill to keep context lean and execution fast across backend tasks.

---

## 1. Search Narrowly, Read Slices

- Locate routes, DTOs, services, and repositories with narrow `rg` / `Select-String` queries inside `src/modules/<domain>/` and `test/`.
- Read only the relevant slice (`StartLine` / `EndLine` <= 150 lines) instead of full 1,000+ line repositories or `openapi.json`.
- Never read `node_modules`, `dist`, `drizzle/` snapshots, or `package-lock.json` unless investigating a migration or build error.
- Load only the matching `SKILL.md` for the task (`AGENTS.md` Section 7).

## 2. Batch Independent Operations

- Read the route, DTO, service, and matching test in parallel in one turn; apply independent edits across layers in parallel.
- Keep changes tightly scoped to the affected module and its contract tests.

## 3. Targeted-First Verification

- Format only modified files (`npx prettier --write <files>`).
- Run the affected unit test directly with `npx tsx --env-file-if-exists=.env --test --test-force-exit test/<affected>.test.ts` before running broader gates (`npm run typecheck`, `npm run lint`, `npm run build`) once at the final checkpoint.
- Summarize failures using the first concrete error and test counts instead of dumping full ESLint/test logs.
