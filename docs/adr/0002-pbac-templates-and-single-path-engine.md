# ADR 0002: PBAC Policy Templates & Single-Path Engine

- **Status**: Accepted
- **Context**: Admins want one-click presets (`OWN`, `ASSIGNED`, `TEAM`, `DEPARTMENT`, `SHIFT`, `GEO`, `DEPARTMENT_AND_SHIFT`, `ALL`) while keeping runtime evaluation and SQL compilation auditable and predictable.
- **Decision**: `POST /policies/from-template` expands each preset into a standard `Policy` row with an explicit JSON condition tree (`PolicyConditionTree`). No template-specific branching exists in `pbac.evaluator.ts` or `pbac.compiler.ts`.
- **Consequences**: Every policy is editable, dry-run testable via `POST /policies/evaluate`, and compiled/evaluated through one unified code path.
