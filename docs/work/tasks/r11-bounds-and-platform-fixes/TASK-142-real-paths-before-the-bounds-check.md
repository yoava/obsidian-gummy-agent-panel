---
status: active
release: r11-bounds-and-platform-fixes
number: 142
prd: PRD-004.R7
---

# TASK-142 — Real paths before the vault-bounds check

Lives in `docs/work/tasks/<rNN-slug>/` with status `planned` or `active`;
`make close DOC=<this file>` in the landing commit sets `closed` and moves it to
`docs/records/tasks/`.

## Spec

Size M, `fix`, the owner's decision of 2026-10-17 (1.0.0 known issue; risk
row 2 of the release's risk table). Vault bounds compare path spelling, so a
folder symlinked or junctioned into the vault counts as inside it: edit cards
and the change list place the path as the vault's own (`placeInVault`,
`src/edits.ts`; DES-004 Edit planning), and `obsidian_rename` moves a note into
it (`src/mcp/vault-tools.ts`; DES-006 Tool contract step 3). PRD-002.R6 and
PRD-004.R7 name the intended behavior; `docs/current/SECURITY.md` discloses
the bound.

Acceptance:

- AC-1: An edit whose target's real path lies outside the vault root's real path is
  shown as outside the vault on the card and in the change list.
- AC-2: `obsidian_rename` refuses a target whose parent folder's real path lies
  outside the vault, with an error naming the folder.
- AC-3: A vault whose root is itself a symlink still places its own files.
- AC-4: A root whose real path cannot be read (a non-local file system) falls back
  to spelling, and the card says so.
- AC-5: SECURITY.md, DES-004, DES-006 and the notes' known issue are rewritten.

## Scope

Expected files: `src/edits.ts`, `src/mcp/vault-tools.ts`, one shared
real-path module, `tests/edits.test.mjs`, `tests/mcp.test.mjs`,
DES-004, DES-006, `docs/current/SECURITY.md`, `RELEASE_NOTES.md`.

Negative scope: non-dot names other tools load (`CLAUDE.md`, `lefthook.yml`;
backlog, no fix), the WSL `/mnt` mapping (task 143), the platform case rule
(DES-004 states it).

## Plan

One helper resolves the vault root and a target with `fs.realpath.native`,
cached per root for the turn, and feeds `vaultRelativePath` the real forms;
both callers use it. Tests create a temporary vault with a real symlink and
skip where the platform refuses symlinks. Then `make verify` and a vault run
with a symlinked folder on Linux and a junction on Windows, recorded in
`docs/records/verification/`.

Risks: a realpath per card on a slow volume (the cache bounds it); vaults that
symlink shared folders lose rename into them (accepted by the owner).
Rejected: refusing every symlink target outright, which also blocks reading
them for the diff.

## Run log

- 2026-12-20: owner patch `docs/work/patches/real-path/` applied (W24, relayed
  yes verified with cos-verify). `src/real-path.ts` (`realPathOf`, layer 2,
  the only `node:fs` user besides `cli`); `placeInVault` takes it as `real`;
  `folderOutsideRealVault` in `edits` for the rename, injected into
  `createVaultTools` by the view (A7). Tests: `tests/real-path.test.mjs`
  with real symlinks (junctions on Windows), skipped where refused.

Deviations: no per-turn cache (one `realpath` per placement); a root whose
real path cannot be read falls back to spelling without a note on the card,
since `getVaultPath` already throws for a non-local vault and a local root
that fails `realpath` is an I/O error, not a mode to explain.

## Independent review

Fable, 2026-12-20, on 7733dae: Fail. Blockers: a dangling link inside the
vault (target missing) was placed inside on Linux and Windows, since every
`realpath` error climbed and kept the name; the catch was fail-open for
ELOOP, EACCES and WSL links win32 cannot follow. Should-fix: `..` after a
link was folded before `realpath`; DES-006 still denied the check; AC-4's
card note; optional injections failing open; no Linux or Windows run. Fixed
in e01dffa and 31f3403. Recheck: Pass (AC-1, 2, 3, 5 met; AC-4 card note left
to the owner), with one should-fix: an `lstat` that also failed (EACCES,
ELOOP) threw, so the rename check failed open; fixed in the next commit.

## Outcome

- [x] AC-1: `placeInVault` with `realPathOf`, used by `view.vaultRelative` and `TabEditTracker.resolve`; test "spelled inside the vault but linked out of it".
- [x] AC-2: `folderOutsideRealVault`, error `<folder> leads outside the vault`; test "a rename into a folder linked out of the vault names that folder".
- [x] AC-3: test "a vault whose root is a link", reported resolved and as spelled.
- [ ] AC-4: falls back to spelling (tests "cannot be read"); the card note is not added (deviation above), so the item waits for the owner to keep or drop it.
- [x] AC-5: SECURITY.md, DES-004, DES-006 rewritten, and DES-001's layer table and A8; the 1.0.0 known issue stays in that release's notes, the Unreleased notes state the fix.
