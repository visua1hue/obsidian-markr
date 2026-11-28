import { TFile, TFolder, type TAbstractFile } from "obsidian";

import type MarkrPlugin from "../main";
import type { MarkerDef } from "../settings/types";
import {
	forgetAllIcons,
	isSvgFile,
	moveVaultIcon,
	redrawVaultIcon,
	vaultIconFor,
	vaultIconPath,
	vaultIcons,
} from "./vaultIcons";

/** `path` after `from` was renamed to `to`, when `path` is `from` or inside it. */
function renamedPath(path: string, from: string, to: string): string | null {
	if (path === from) return to;
	if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
	return null;
}

function markerPaths(markers: readonly MarkerDef[]): string[] {
	const paths: string[] = [];
	for (const m of markers) {
		const path = m.kind === "custom" && m.icon ? vaultIconPath(m.icon) : null;
		if (path !== null) paths.push(path);
	}
	return paths;
}

/**
 * Keeps vault icons in step with their files: an edited, created or deleted
 * SVG redraws the badges showing it, and a rename (of the file or a folder
 * above it) moves the markers using it to the new path.
 */
export function registerVaultIconEvents(plugin: MarkrPlugin): void {
	const { vault } = plugin.app;
	vaultIcons.attach(plugin.app);
	plugin.register(() => {
		vaultIcons.detach();
		forgetAllIcons();
	});

	const redraw = (paths: readonly string[]) => {
		for (const path of paths) redrawVaultIcon(path);
	};

	/** The file, or for a folder every marker icon inside it. */
	const affected = (file: TAbstractFile): string[] => {
		if (file instanceof TFile) return isSvgFile(file) ? [file.path] : [];
		if (!(file instanceof TFolder)) return [];
		return markerPaths(plugin.settings.markers).filter((p) => p.startsWith(`${file.path}/`));
	};

	// After layout ready: while the vault loads, "create" fires once for every
	// existing file. Badges drawn before then may not have found their file yet,
	// so they're drawn once more.
	plugin.app.workspace.onLayoutReady(() => {
		redraw(markerPaths(plugin.settings.markers));
		plugin.registerEvent(vault.on("modify", (file) => redraw(affected(file))));
		plugin.registerEvent(vault.on("create", (file) => redraw(affected(file))));
		plugin.registerEvent(vault.on("delete", (file) => redraw(affected(file))));
		plugin.registerEvent(vault.on("rename", (file, oldPath) => onRename(file, oldPath)));
	});

	const onRename = (file: TAbstractFile, oldPath: string) => {
		const moves = new Map<string, string>();
		for (const path of markerPaths(plugin.settings.markers)) {
			const to = renamedPath(path, oldPath, file.path);
			if (to !== null) moves.set(path, to);
		}
		if (file instanceof TFile && isSvgFile(file)) moves.set(oldPath, file.path);
		if (moves.size === 0) return;

		for (const [from, to] of moves) moveVaultIcon(from, to);
		// A folder's files get their new paths only after its rename event, so
		// the moved icons find their files once this event is done.
		window.setTimeout(() => redraw([...new Set(moves.values())]), 0);

		const renames = markerPaths(plugin.settings.markers).some((p) => moves.has(p));
		if (!renames) return;
		void plugin.updateSettings((settings) => ({
			...settings,
			markers: settings.markers.map((m) => {
				if (m.kind !== "custom" || !m.icon) return m;
				const path = vaultIconPath(m.icon);
				const to = path === null ? undefined : moves.get(path);
				return to === undefined ? m : { ...m, icon: vaultIconFor(to) };
			}),
		}));
	};
}
