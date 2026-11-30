// Marker icons drawn from SVG files in the vault. A marker stores the file's
// path (`vault:<path>`), not a copy, so editing the file updates the icon.
// Files are read and cleaned once per version and cached; vault events redraw
// every badge that shows a file when it changes.

import { type App, TFile, getIcon } from "obsidian";

import { ICON_BOX, idPrefixFor, importSvg, renameIds } from "./svgImport";

const VAULT_ICON_PREFIX = "vault:";
/** Bigger files are skipped without being read. */
const MAX_FILE_BYTES = 200_000;
/** Cleaned icons kept in memory, least recently used dropped first. */
const MAX_CACHED = 200;
/** The file each element showing a vault icon was last drawn from. */
const PATH_ATTR = "data-mr-vault-icon";

export function vaultIconFor(path: string): string {
	return VAULT_ICON_PREFIX + path;
}

/** The file path of a vault icon, else null (an Obsidian icon ID). */
export function vaultIconPath(icon: string): string | null {
	return icon.startsWith(VAULT_ICON_PREFIX) ? icon.slice(VAULT_ICON_PREFIX.length) : null;
}

export function isSvgFile(file: TFile): boolean {
	return file.extension.toLowerCase() === "svg";
}

/** A file's cleaned icon for one version of it, or why it can't be used. */
type Loaded =
	| { readonly mtime: number; readonly g: SVGGElement }
	| { readonly mtime: number; readonly error: string };

class VaultIconStore {
	private app: App | null = null;
	private readonly cache = new Map<string, Loaded>();
	private readonly pending = new Map<string, Promise<Loaded>>();
	/** Whether each file read so far is usable, by path. Small, so never trimmed. */
	private readonly checked = new Map<string, { readonly mtime: number; readonly ok: boolean }>();

	attach(app: App): void {
		this.app = app;
	}

	/** False once the plugin unloaded. */
	get attached(): boolean {
		return this.app !== null;
	}

	detach(): void {
		this.app = null;
		this.cache.clear();
		this.pending.clear();
		this.checked.clear();
	}

	file(path: string): TFile | null {
		const file = this.app?.vault.getFileByPath(path) ?? null;
		return file && isSvgFile(file) ? file : null;
	}

	/** The cached result for the file as it is now, else undefined. */
	peek(file: TFile): Loaded | undefined {
		const hit = this.cache.get(file.path);
		if (!hit || hit.mtime !== file.stat.mtime) return undefined;
		// Map order is insertion order: re-insert to mark it recently used.
		this.cache.delete(file.path);
		this.cache.set(file.path, hit);
		return hit;
	}

	/** Whether the file as it is now can be used as an icon, or undefined until read. */
	usable(file: TFile): boolean | undefined {
		const hit = this.checked.get(file.path);
		return hit && hit.mtime === file.stat.mtime ? hit.ok : undefined;
	}

	load(file: TFile): Promise<Loaded> {
		const hit = this.peek(file);
		if (hit) return Promise.resolve(hit);
		const key = `${file.path}\n${file.stat.mtime}`;
		let pending = this.pending.get(key);
		if (!pending) {
			pending = this.read(file).finally(() => this.pending.delete(key));
			this.pending.set(key, pending);
		}
		return pending;
	}

	invalidate(path: string): void {
		this.cache.delete(path);
		this.checked.delete(path);
	}

	private async read(file: TFile): Promise<Loaded> {
		const { mtime, size } = file.stat;
		let loaded: Loaded;
		if (size > MAX_FILE_BYTES) {
			loaded = { mtime, error: "the file is larger than 200 KB" };
		} else if (!this.app) {
			return { mtime, error: "the plugin is unloaded" };
		} else {
			try {
				const source = await this.app.vault.cachedRead(file);
				loaded = { mtime, g: importSvg(source, idPrefixFor(file.path)) };
			} catch (e) {
				loaded = { mtime, error: e instanceof Error ? e.message : String(e) };
			}
		}
		// For debugging only: the picker hides files that can't be used.
		if ("error" in loaded) console.warn(`Markr: can't use ${file.path} as an icon: ${loaded.error}`);
		// Saved again while it was read: the content may belong to either
		// version, so it isn't cached. The save's modify event reads it again.
		if (!this.app || file.stat.mtime !== mtime) return loaded;
		this.checked.set(file.path, { mtime, ok: "g" in loaded });
		this.cache.set(file.path, loaded);
		while (this.cache.size > MAX_CACHED) {
			const oldest = this.cache.keys().next();
			if (oldest.done) break;
			this.cache.delete(oldest.value);
		}
		return loaded;
	}
}

export const vaultIcons = new VaultIconStore();

/** What an element shows around its icon. */
export interface IconSlot {
	/** Called once the icon is drawn. */
	drawn?(el: HTMLElement): void;
	/** Draws what shows while the icon is missing, unusable or still loading. */
	missing(el: HTMLElement): void;
}

/** The slot each element showing a vault icon was drawn with, for redraws. */
const slots = new WeakMap<HTMLElement, IconSlot>();
/** The latest draw of each element, so an older read finishing late is dropped. */
const draws = new WeakMap<HTMLElement, number>();
let drawCount = 0;

/**
 * Every element drawn with each file, held weakly. Reading view takes
 * sections out of the DOM while they're scrolled away, so a DOM query would
 * miss them; this reaches them too.
 */
const shown = new Map<string, Set<WeakRef<HTMLElement>>>();

/**
 * Drops an element's entry once it is collected. Without this, entries for
 * discarded elements stayed until their file changed: every settings render
 * rebuilds each vault-icon row, so the sets grew with each render.
 */
const collected = new FinalizationRegistry<{ path: string; ref: WeakRef<HTMLElement> }>(
	({ path, ref }) => {
		const refs = shown.get(path);
		if (!refs) return;
		refs.delete(ref);
		if (refs.size === 0) shown.delete(path);
	},
);

function track(el: HTMLElement, path: string): void {
	let refs = shown.get(path);
	if (!refs) {
		refs = new Set();
		shown.set(path, refs);
	}
	const ref = new WeakRef(el);
	refs.add(ref);
	collected.register(el, { path, ref });
}

/** Elements still showing `path`, dropping the collected and redrawn ones. */
function showing(path: string): HTMLElement[] {
	const refs = shown.get(path);
	if (!refs) return [];
	const els: HTMLElement[] = [];
	for (const ref of refs) {
		const el = ref.deref();
		if (el && el.getAttribute(PATH_ATTR) === path) els.push(el);
		else refs.delete(ref);
	}
	if (refs.size === 0) shown.delete(path);
	return els;
}

/**
 * Draws `icon` into `el`: an Obsidian icon ID, or a vault icon read from its
 * file. A vault icon that isn't cached yet shows `slot.missing` until the file
 * is read.
 */
export function drawIcon(el: HTMLElement, icon: string, slot: IconSlot): void {
	const path = vaultIconPath(icon);
	if (path === null) {
		forgetIcon(el);
		const svg = getIcon(icon);
		if (svg) show(el, svg, slot);
		else slot.missing(el);
		return;
	}
	if (el.getAttribute(PATH_ATTR) !== path) {
		el.setAttribute(PATH_ATTR, path);
		track(el, path);
	}
	slots.set(el, slot);
	drawVaultIcon(el, path, slot, false);
}

/** Stops `el` from redrawing with a vault icon's file, once it shows no icon. */
export function forgetIcon(el: HTMLElement): void {
	el.removeAttribute(PATH_ATTR);
	draws.delete(el);
}

/**
 * `keep` leaves the current drawing up while the file is read, so a redraw
 * after an edit doesn't flash the fallback.
 */
function drawVaultIcon(el: HTMLElement, path: string, slot: IconSlot, keep: boolean): void {
	const draw = ++drawCount;
	draws.set(el, draw);
	const file = vaultIcons.file(path);
	if (!file) {
		slot.missing(el);
		return;
	}
	const hit = vaultIcons.peek(file);
	if (hit) {
		if ("g" in hit) show(el, svgFor(el, hit.g), slot);
		else slot.missing(el);
		return;
	}
	if (!keep) slot.missing(el);
	void vaultIcons.load(file).then((loaded) => {
		// A later draw, or another icon, replaced this one.
		if (draws.get(el) !== draw) return;
		if ("g" in loaded) show(el, svgFor(el, loaded.g), slot);
		else slot.missing(el);
	});
}

function show(el: HTMLElement, svg: SVGSVGElement, slot: IconSlot): void {
	el.empty();
	el.appendChild(svg);
	slot.drawn?.(el);
}

/**
 * A fresh <svg> around a copy of the icon. Each copy gets its own ids:
 * url(#id) resolves to the first match in the page, and a match inside a
 * hidden tab doesn't render, which would break gradients and masks here.
 */
function svgFor(el: HTMLElement, g: SVGGElement): SVGSVGElement {
	const svg = createSvg("svg", { cls: "svg-icon", attr: { viewBox: `0 0 ${ICON_BOX} ${ICON_BOX}` } });
	const copy = el.doc.importNode(g, true);
	const n = ++drawCount;
	renameIds(copy, (id) => `${id}-${n}`);
	svg.appendChild(copy);
	return svg;
}

/** Redraws every element that shows the file at `path`. */
export function redrawVaultIcon(path: string): void {
	if (!vaultIcons.attached) return;
	vaultIcons.invalidate(path);
	for (const el of showing(path)) {
		const slot = slots.get(el);
		if (slot) drawVaultIcon(el, path, slot, true);
	}
}

/** Points every element that shows `from` at `to` and redraws it, for a renamed file. */
export function moveVaultIcon(from: string, to: string): void {
	if (!vaultIcons.attached) return;
	vaultIcons.invalidate(from);
	vaultIcons.invalidate(to);
	for (const el of showing(from)) {
		el.setAttribute(PATH_ATTR, to);
		track(el, to);
		const slot = slots.get(el);
		if (slot) drawVaultIcon(el, to, slot, true);
	}
}

/** Drops the element registry when the plugin unloads. */
export function forgetAllIcons(): void {
	shown.clear();
}
