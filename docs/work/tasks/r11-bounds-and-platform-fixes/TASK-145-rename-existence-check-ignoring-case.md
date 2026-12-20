---
status: active
release: r11-bounds-and-platform-fixes
number: 145
size: S
prd: PRD-004.R7
---

# TASK-145 — Rename existence check ignoring case

Lives in `docs/work/tasks/<rNN-slug>/` with status `planned` or `active`;
`make close DOC=<this file>` in the landing commit sets `closed` and moves it to
`docs/records/tasks/`.

## Spec

Size S, `fix`, the owner's decision of 2026-10-17 (1.0.0 known issue; risk
row 5). `obsidian_rename` checks the target with an exact-string lookup in the
vault index (`src/mcp/vault-tools.ts`, DES-006 Tool contract step 3), so on a
case-insensitive file system `Notes/README.md` renamed to `notes/readme.md`
may replace an existing `readme.md`. Unverified: Obsidian's rename may refuse
it. PRD-004.R7 names the intended behavior.

Acceptance:

- AC-1: Evidence first: the behavior in a vault on macOS or Windows, recorded in
  `docs/records/verification/`. If Obsidian refuses the overwrite, the task
  closes with that record and the notes' known issue is dropped.
- AC-2: Otherwise, on win32 and darwin the check compares case-folded paths, so a
  target matching another file only by case is refused with the existing
  error naming that file.
- AC-3: A rename that changes only the case of the note's own name succeeds.
- AC-4: Linux is unchanged.

## Scope

Expected files: `src/mcp/vault-tools.ts`, a case-folding helper shared with
`namesIgnoreCase` (`src/edits.ts`), `tests/mcp.test.mjs`, DES-006,
`RELEASE_NOTES.md`.

Negative scope: the platform-versus-volume rule (DES-004 states that a
case-sensitive volume on Windows over-matches), Unicode form folding on
macOS (`namesIgnoreForm`), the non-dot tool-loaded names (backlog).

## Plan

Walk the vault index comparing folded paths, allowing the file's own path.
Rejected: `fs.existsSync` on the adapter path, which also matches the file
itself and bypasses the index DES-006 names as the source of truth.

## Run log

- `mcp/paths` may import nothing (architecture rule A7, protected test), so
  it cannot import `sameIgnoringCase` from `edits`: the view passes it (or
  null off win32 and darwin) to `createVaultTools`, which hands it to
  `existingTargetPath`.
- No vault was available to the implementer: the evidence record of AC-1 is
  owed to the owner (Obsidian on macOS or Windows).

## Independent review

Not required (S)

## Outcome

- [ ] AC-1: not met by evidence; the vault check is owed (owner, at the release pass). The fix below is correct whether or not Obsidian also refuses; if it does, the owner may drop the fix.
- [x] AC-2: `existingTargetPath` with `sameIgnoringCase` walks `getAllLoadedFiles()` where `namesIgnoreCase(process.platform)`; error names the existing path (`tests/mcp.test.mjs`).
- [x] AC-3: the note's own path is skipped; test "changes only the case of the note's own name".
- [x] AC-4: `null` comparison off win32 and darwin leaves the exact lookup; test "stays exact".

Reopened 2026-12-20: AC-1 has no evidence yet (Fable review). Deviation: the case helper reaches `mcp/paths` as a parameter, not an import (A7).
