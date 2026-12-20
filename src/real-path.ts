import { realpathSync } from "node:fs";

/** A path's real form, links and junctions followed, or null when it cannot be read. */
export type RealPath = (path: string) => string | null;

/**
 * `path` (absolute, already resolved) with every symlink and junction followed
 * (`fs.realpath.native`), the one place the panel reads real paths
 * (PRD-002.R6, PRD-004.R7). A path that does not exist yet, such as a file an
 * edit creates, resolves its nearest existing ancestor and keeps the missing
 * names after it. Null when nothing up to the anchor resolves, or for a `.` or
 * `..` segment.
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
