---
status: active
release: r11-bounds-and-platform-fixes
number: 143
size: M
prd: PRD-002.R6
---

# TASK-143 — Map WSL mounts onto the vault

Lives in `docs/work/tasks/<rNN-slug>/` with status `planned` or `active`;
`make close DOC=<this file>` in the landing commit sets `closed` and moves it to
`docs/records/tasks/`.

## Spec

Size M, `fix`, the owner's decision of 2026-10-17 (1.0.0 known issue; risk
row 7, the highest residual score). Under a profile that runs via WSL the CLI
reports `/mnt/<drive>/...` paths; `placeInVault` (`src/edits.ts`) places such
a path only when the root is spelled the same way, so edit cards, the change
list (PRD-002.R6, R7) and the restore dialog (PRD-002.R14) treat vault files
as outside the vault. The edits themselves are correct.

Acceptance:

- AC-1: With a WSL profile and the vault at `C:\Users\me\Vault`, an edit reported as
  `/mnt/c/Users/me/Vault/Notes/a.md` shows as `Notes/a.md` on the card, in
  the change list and in the restore dialog; the drive letter matches in
  either case.
- AC-2: The mapping applies only to the WSL profile's session, never to a native
  profile or on macOS and Linux.
- AC-3: A vault opened through `//wsl.localhost/` is unchanged (DES-004 bound).
- AC-4: DES-004 Edit planning and the notes' known issue are rewritten.

## Scope

Expected files: `src/edits.ts` or a new pure path module, the edit-planning
caller that knows the session's profile, `tests/edits.test.mjs`, DES-004,
`RELEASE_NOTES.md`.

Negative scope: a custom mount root (`automount.root` other than `/mnt`),
`\\wsl$` paths, symlinks (task 142).

## Plan

A pure `wslMountToWindows(path)` returns `<D>:/...` for `/mnt/<d>/...` and
null otherwise; `placeInVault` takes a `useWsl` flag and maps before the
existing comparison. Tests first, then `make verify`, then the owner's check
in the F15 vault under its WSL profile, recorded in
`docs/records/verification/`.

Rejected: respelling the vault root as `/mnt/<d>/` instead, since the root's
form decides the separator rules in `vaultRelativePath`.

## Run log

- Edit planning knows the profile through the view: `TabEditTracker`'s
  `EditVault` gains `useWsl`, and `view.vaultRelative` takes the tab; both
  read the tab's profile as the shell escape does.
- The restore dialog places paths through the same `TabEditTracker.resolve`.
- No Windows host was available: the check in the F15 vault is owed.

## Independent review

Fable, 2026-12-20, on 6327f7f: Fail. Blocker: the mapping ran before `..` was resolved, so `/mnt/c/../../vault/secret.md` (the Linux `/vault`) was placed in a vault at `C:\vault`. Should-fix: the WSL flag came from the live profile, not the running session; non-default mounts read as drives (undocumented). Fixed in 6cfd756. Recheck on 01e0f45: B1, S1 fixed; Fail on N1, the fallback re-reading a non-mapped path as Windows (`C:/vault/secret.md`, `x\\..\\b.md`, a UNC spelling placed in the vault). Fixed in the next commit: under WSL only a mapped or a POSIX-relative path is placed. Second recheck on 31aa1e8: Pass (N1 and the trailing-space nit fixed; device names such as `NUL` placed as names, a nit for the backlog).

## Outcome

- [x] AC-1: `placeInVault(..., useWsl)` maps `/mnt/<drive>` through `wslMountToWindows`; `tests/edits.test.mjs` covers `/mnt/c` and `/mnt/C`. Card, change list and restore dialog all place through `TabEditTracker.resolve` or `view.vaultRelative`. The vault check on the F15 is owed.
- [x] AC-2: the flag is the running session's launch (`launchTarget.useWsl`), else the profile's, and maps only on win32; tests: native profile, macOS, Linux.
- [x] AC-3: a `//wsl.localhost/` root keeps its UNC anchor; test "unchanged by the mapping".
- [x] AC-4: DES-004 Edit planning and the release notes rewritten.

Not closed: M work needs an independent review; the reviewer closes it with `make close`.
