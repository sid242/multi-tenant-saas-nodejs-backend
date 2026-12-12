---
name: bounded-debugging
description: Investigate a specific failing test, build, lint check, runtime error, or regression without repeated scans or unbounded retries.
---

# Bounded debugging

1. Record the exact symptom, command, exit code and scope. Inspect git status and the relevant diff; preserve user changes.
2. Locate the first actionable error with a narrow rg search. Read the owning implementation and nearest test, not complete logs or generated files.
3. Form one hypothesis and run the smallest discriminating non-watch check. Redirect large stdout/stderr to a temporary file outside the repository, capture the exit code immediately and show only the first 20 matching errors and last 40–60 lines. In PowerShell capture $LASTEXITCODE before Get-Content; in POSIX shell capture $? before tail. Never print credentials.
4. Make the smallest scoped fix. Repeat the relevant check only after code, input or environment changes. Run full gates only at the final applicable checkpoint.
5. Allow at most two evidence-driven retries after the initial failure; stop after three unsuccessful approaches. Missing prerequisites are blockers; avoid indefinite polling, watch processes or repeated installations.
6. Review the scoped diff and report the cause, changed files and actual validation outcomes. Do not broaden scope, mass-format, upgrade dependencies or delegate without authorization.
