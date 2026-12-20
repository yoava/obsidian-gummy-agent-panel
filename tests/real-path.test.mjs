import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const { realPathOf } = await import("./.build/real-path.mjs");
const { placeInVault, folderOutsideRealVault } = await import("./.build/edits.mjs");

/** A vault with a folder linked inside it and one linked out of it; null where symlinks are refused. */
function fixture(t) {
	const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "ai-agent-panel-real-")));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const vault = path.join(base, "vault");
	const outside = path.join(base, "outside");
	mkdirSync(path.join(vault, "Notes"), { recursive: true });
	mkdirSync(outside);
	writeFileSync(path.join(vault, "Notes", "a.md"), "a");
	writeFileSync(path.join(outside, "b.md"), "b");
	try {
		symlinkSync(path.join(outside, "gone"), path.join(vault, "Dangling"), "junction");
		symlinkSync(outside, path.join(vault, "Linked"), "junction");
		symlinkSync(path.join(vault, "Notes"), path.join(vault, "Alias"), "junction");
		symlinkSync(vault, path.join(base, "vault-link"), "junction");
	} catch {
		t.skip("this platform refuses symlinks");
		return null;
	}
	return { base, vault, outside };
}

const platform = process.platform;

test("PRD-002.R6: realPathOf follows links and keeps the names that do not exist yet", (t) => {
	const f = fixture(t);
	if (!f) return;
	assert.equal(realPathOf(path.join(f.vault, "Linked", "b.md")), path.join(f.outside, "b.md"));
	assert.equal(realPathOf(path.join(f.vault, "Linked", "new", "c.md")), path.join(f.outside, "new", "c.md"));
	assert.equal(realPathOf(path.join(f.vault, "Notes", "a.md")), path.join(f.vault, "Notes", "a.md"));
	// POSIX applies `..` after the link; Windows folds it from the spelling first.
	const afterLink = platform === "win32" ? path.join(f.vault, "x") : path.join(f.outside, "..", "x");
	assert.equal(realPathOf(`${f.vault}/Linked/../x`), afterLink, "an existing .. resolves as the OS does");
	assert.equal(realPathOf(`${f.vault}/missing/../x`), platform === "win32" ? path.join(f.vault, "x") : null, "a .. after a missing name: refused on POSIX, folded on Windows");
});

test("PRD-002.R6: an edit spelled inside the vault but linked out of it is outside", (t) => {
	const f = fixture(t);
	if (!f) return;
	const root = () => f.vault;
	assert.equal(placeInVault(path.join(f.vault, "Linked", "b.md"), root, platform, false, realPathOf), null);
	assert.equal(placeInVault(path.join(f.vault, "Linked", "new.md"), root, platform, false, realPathOf), null, "a new file there");
	assert.equal(placeInVault(path.join(f.vault, "Notes", "a.md"), root, platform, false, realPathOf), "Notes/a.md");
	assert.equal(placeInVault(path.join(f.vault, "Alias", "a.md"), root, platform, false, realPathOf), "Alias/a.md", "a link inside the vault stays inside");
	assert.equal(placeInVault(path.join(f.vault, "Linked", "b.md"), root, platform), "Linked/b.md", "without real paths the spelling decides");
});

test("PRD-002.R6: a vault whose root is a link still places its own files", (t) => {
	const f = fixture(t);
	if (!f) return;
	const root = () => path.join(f.base, "vault-link");
	assert.equal(placeInVault(path.join(f.vault, "Notes", "a.md"), root, platform, false, realPathOf), "Notes/a.md", "reported resolved");
	assert.equal(placeInVault(path.join(f.base, "vault-link", "Notes", "a.md"), root, platform, false, realPathOf), "Notes/a.md", "reported as spelled");
	assert.equal(placeInVault(path.join(f.outside, "b.md"), root, platform, false, realPathOf), null);
});

test("PRD-002.R6: where the root's real path cannot be read, the spelling decides", () => {
	const real = () => null;
	assert.equal(placeInVault("/home/me/vault/a.md", () => "/home/me/vault", "linux", false, real), "a.md");
	assert.equal(placeInVault("/elsewhere/a.md", () => "/home/me/vault", "linux", false, real), null);
});

test("PRD-004.R7: a rename into a folder linked out of the vault names that folder", (t) => {
	const f = fixture(t);
	if (!f) return;
	assert.equal(folderOutsideRealVault("Linked/b2.md", f.vault, realPathOf, platform), "Linked");
	assert.equal(folderOutsideRealVault("Linked/new/c.md", f.vault, realPathOf, platform), "Linked/new");
	assert.equal(folderOutsideRealVault("Notes/new/c.md", f.vault, realPathOf, platform), null);
	assert.equal(folderOutsideRealVault("Alias/c.md", f.vault, realPathOf, platform), null);
	assert.equal(folderOutsideRealVault("top.md", f.vault, realPathOf, platform), null, "the root");
	assert.equal(folderOutsideRealVault("Notes/a.md", path.join(f.base, "vault-link"), realPathOf, platform), null, "a linked root");
	assert.equal(folderOutsideRealVault("Linked/b.md", f.vault, () => null, platform), null, "root unreadable: the spelling decides");
});

test("PRD-002.R6: a dangling link inside the vault is outside, since a write would follow it out", (t) => {
	const f = fixture(t);
	if (!f) return;
	assert.equal(realPathOf(path.join(f.vault, "Dangling")), null);
	assert.equal(realPathOf(path.join(f.vault, "Dangling", "c.md")), null);
	const root = () => f.vault;
	assert.equal(placeInVault(path.join(f.vault, "Dangling"), root, platform, false, realPathOf), null);
	assert.equal(placeInVault(path.join(f.vault, "Dangling", "c.md"), root, platform, false, realPathOf), null);
	assert.equal(folderOutsideRealVault("Dangling/c.md", f.vault, realPathOf, platform), "Dangling", "refused, not left to the spelling");
});

test("PRD-002.R6: a target whose real path cannot be read is outside when the root's can be", () => {
	const real = (p) => (p === "/home/me/vault" ? "/home/me/vault" : null);
	assert.equal(placeInVault("/home/me/vault/a.md", () => "/home/me/vault", "linux", false, real), null);
	assert.equal(folderOutsideRealVault("Notes/a.md", "/home/me/vault", real, "linux"), "Notes");
});

test("PRD-002.R6: a .. after a link is placed where the OS opens it, not where the spelling folds it", (t) => {
	const f = fixture(t);
	if (!f) return;
	writeFileSync(path.join(f.vault, "secret.md"), "s");
	const root = () => f.vault;
	// On POSIX Linked/.. is the outside folder's parent; Windows folds it to the vault.
	const folded = platform === "win32" ? "secret.md" : null;
	assert.equal(placeInVault(`${f.vault}/Linked/../secret.md`, root, platform, false, realPathOf), folded);
	assert.equal(placeInVault(`${f.vault}/Alias/../a.md`, root, platform, false, realPathOf), "a.md", "Alias is Notes, so .. is the vault");
	assert.equal(placeInVault("Linked/../secret.md", root, platform, false, realPathOf), folded, "relative, too");
	assert.equal(placeInVault("Notes/a.md", root, platform, false, realPathOf), "Notes/a.md");
});

test("PRD-002.R6: under WSL a path with .. is never opened through the mapping when real paths decide", () => {
	const real = (p) => p.replace(/\\/g, "/");
	const root = () => "C:\\vault";
	assert.equal(placeInVault("/mnt/c/vault/Linked/../secret.md", root, "win32", true, real), null);
	assert.equal(placeInVault("/mnt/c/vault/Notes/a.md", root, "win32", true, real), "Notes/a.md");
	assert.equal(placeInVault("/mnt/c/vault/a.md ", root, "win32", true, real), null, "the trailing-space rule holds with real paths");
});

test("PRD-002.R6: a path whose lstat fails too is unknown, not an error", (t) => {
	if (platform === "win32" || process.getuid?.() === 0) return t.skip("needs POSIX modes and a non-root user");
	const f = fixture(t);
	if (!f) return;
	const locked = path.join(f.outside, "locked");
	mkdirSync(path.join(locked, "in"), { recursive: true });
	symlinkSync(path.join(locked, "in"), path.join(f.vault, "Locked"));
	chmodSync(locked, 0o000);
	try {
		assert.equal(realPathOf(path.join(f.vault, "Locked", "sub", "a.md")), null);
		assert.equal(folderOutsideRealVault("Locked/sub/a.md", f.vault, realPathOf, platform), "Locked/sub", "the rename is refused");
	} finally {
		// Before the fixture's cleanup, which cannot remove a folder it may not search.
		chmodSync(locked, 0o755);
	}
});
