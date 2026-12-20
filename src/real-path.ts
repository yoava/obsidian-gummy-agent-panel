import { lstatSync, realpathSync } from "node:fs";

/** A path's real form, links and junctions followed, or null when it cannot be read. */
export type RealPath = (path: string) => string | null;

/**
 * `path` (absolute, already resolved) with every symlink and junction followed
 * (`fs.realpath.native`), the one place the panel reads real paths
 * (PRD-002.R6, PRD-004.R7). A path that does not exist yet, such as a file an
 * edit creates, resolves its nearest existing ancestor and keeps the missing
 * names after it. Null when nothing up to the anchor resolves, for a `.` or
 * `..` segment, and for a name that exists but does not resolve (a dangling
 * or looping link, a folder it may not read): where that leads is unknown.
 */
export function realPathOf(path: string): string | null {
	const missing: string[] = [];
	let current = path;
	for (;;) {
		try {
			const real = realpathSync.native(current);
			if (missing.length === 0) return real;
			const separator = real.includes("\\") ? "\\" : "/";
			return [real.replace(/[\\/]+$/, ""), ...missing.reverse()].join(separator);
		} catch {
			// Only a name that is not there may be kept as written; a link whose
			// target is missing is there, and the write would follow it.
			// An lstat that fails too (a folder it may not search, a loop) is unknown.
			try {
				if (lstatSync(current, { throwIfNoEntry: false }) !== undefined) return null;
			} catch {
				return null;
			}
			const cut = Math.max(current.lastIndexOf("/"), current.lastIndexOf("\\"));
			const name = current.slice(cut + 1);
			if (cut < 0 || name === "" || name === "." || name === "..") return null;
			missing.push(name);
			// The POSIX root and a drive keep their separator: `/`, `C:/`.
			const anchor = cut === 0 || /^[A-Za-z]:$/.test(current.slice(0, cut));
			current = current.slice(0, anchor ? cut + 1 : cut);
		}
	}
}
