# Pastoral care and member engagement

Extend the existing church management module rather than replacing it. Preserve existing member IDs, attendance, accounts and production data.

## Implementation contract

- Add backward-compatible migrations for care assignments, visits, visitor follow-ups and mentorship. Do not alter or delete existing records.
- Default deny access to confidential care records; enforce explicit care permissions and branch scope server-side on every request. General staff and member portals must not expose counselling notes.
- Record only necessary information, with restricted access, retention controls and audit events that exclude confidential note content.
- Use parameterized SQL, validated inputs, same-origin mutation protection and optimistic concurrency consistent with church-management.js.
- Provide responsive staff interfaces with assignment, due date, status and follow-up workflows. Aggregate reports must exclude confidential notes.
- Gate rollout until migrations and permissions are verified; preserve existing routes and brand assets.

## Acceptance checks

- Unauthorized, cross-branch and ordinary member access denied, including direct record-ID requests.
- Authorized care workers can manage only permitted records; concurrent edits cannot silently overwrite changes.
- No confidential information in public endpoints, general exports, logs or notifications.
- Existing church, finance, academy and member workflows pass regression tests.
- Run npm test, database integration, church integration and church browser tests in an isolated environment before merge.

Status: design contract only; implementation and verification pending.
