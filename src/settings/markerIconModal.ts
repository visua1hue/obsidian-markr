import {
	App,
	type EventRef,
	FuzzyMatch,
	FuzzySuggestModal,
	Platform,
	type TAbstractFile,
	TFile,
	getIconIds,
	setIcon,
} from "obsidian";

import { drawIcon, isSvgFile, vaultIconFor, vaultIcons } from "../icons/vaultIcons";

/**
 * Label of the first entry, which clears the marker's icon so the badge shows
 * the trigger. Title case on purpose, like the "Personalize Markers" heading.
 */
const NO_ICON_LABEL = "No Icon (Reset)";

type IconItem =
	| { readonly kind: "none" }
	| { readonly kind: "file"; readonly file: TFile }
	| { readonly kind: "icon"; readonly id: string };

/** Files checked per batch while the picker reads SVGs it hasn't seen yet. */
const CHECK_BATCH = 20;

/**
 * Searchable list of marker icons: "No Icon (Reset)", then on desktop the vault's SVG
 * files, then Obsidian's icons. SVGs that can't be used as an icon are left
 * out. Picking a file stores its path, so the icon follows edits to the file.
 * The list is desktop only; vault icons still render on mobile when their
 * files sync there.
 */
export class IconPickerModal extends FuzzySuggestModal<IconItem> {
	private checking = false;
	/**
	 * The list while the picker is open. Obsidian asks for it on every
	 * keystroke, and building it walks every file in the vault.
	 */
	private items: IconItem[] | null = null;
	/**
	 * Set once the user moves the selection. A refresh would move it back to
	 * the first entry, "No Icon (Reset)", where Enter clears the icon; after
	 * this, files checked in the background appear on the next keystroke.
	 */
	private navigated = false;
	/** Vault listeners while the picker is open. */
	private vaultRefs: EventRef[] = [];

	constructor(
		app: App,
		private readonly onSelect: (icon: string) => void,
	) {
		super(app);
		this.setPlaceholder("Search icons…");
		this.inputEl.addEventListener("keydown", (e) => {
			if (e.key.startsWith("Arrow") || e.key.startsWith("Page")) this.navigated = true;
		});
		this.modalEl.addEventListener("mousemove", () => {
			this.navigated = true;
		});
	}

	override onOpen(): Promise<void> | void {
		// An SVG added, removed, renamed or edited while the picker is open,
		// such as by sync, shows up without reopening it.
		const { vault } = this.app;
		const onChange = (file: TAbstractFile, oldPath?: string) => {
			const svg = file instanceof TFile && isSvgFile(file);
			if (svg || oldPath?.toLowerCase().endsWith(".svg")) this.refresh();
		};
		this.vaultRefs = [
			vault.on("create", (file) => onChange(file)),
			vault.on("delete", (file) => onChange(file)),
			vault.on("modify", (file) => onChange(file)),
			vault.on("rename", onChange),
		];
		return super.onOpen();
	}

	override onClose(): void {
		for (const ref of this.vaultRefs) this.app.vault.offref(ref);
		this.vaultRefs = [];
		super.onClose();
	}

	override getItems(): IconItem[] {
		if (this.items) return this.items;
		const files: IconItem[] = Platform.isMobile
			? []
			: this.usableSvgFiles().map((file) => ({ kind: "file", file }));
		this.items = [
			{ kind: "none" },
			...files,
			...getIconIds().map((id): IconItem => ({ kind: "icon", id })),
		];
		return this.items;
	}

	override getItemText(item: IconItem): string {
		switch (item.kind) {
			case "none":
				return NO_ICON_LABEL;
			case "file":
				// Search matches the folder too, such as "Icons/flag".
				return item.file.path.replace(/\.svg$/i, "");
			case "icon":
				return item.id;
		}
	}

	override renderSuggestion(match: FuzzyMatch<IconItem>, el: HTMLElement): void {
		const item = match.item;
		el.addClass("mr-icon-suggestion");
		if (item.kind === "none") {
			el.addClass("mr-icon-suggestion--reset");
			el.createSpan({ text: NO_ICON_LABEL, cls: "mr-icon-suggestion-label" });
			return;
		}
		const preview = el.createSpan({ cls: "mr-icon-suggestion-preview" });
		if (item.kind === "icon") {
			setIcon(preview, item.id);
			el.createSpan({ text: item.id, cls: "mr-icon-suggestion-label" });
			return;
		}
		drawIcon(preview, vaultIconFor(item.file.path), { missing: () => {} });
		el.createSpan({ text: item.file.basename, cls: "mr-icon-suggestion-label" });
	}

	override onChooseItem(item: IconItem, _evt: MouseEvent | KeyboardEvent): void {
		switch (item.kind) {
			case "none":
				this.onSelect("");
				return;
			case "file":
				this.onSelect(vaultIconFor(item.file.path));
				return;
			case "icon":
				this.onSelect(item.id);
				return;
		}
	}

	/**
	 * SVG files already checked and usable, by path. Files not checked yet are
	 * read in the background, and the list refreshes once they are.
	 */
	private usableSvgFiles(): TFile[] {
		const usable: TFile[] = [];
		const unchecked: TFile[] = [];
		for (const file of this.app.vault.getFiles()) {
			if (!isSvgFile(file)) continue;
			const ok = vaultIcons.usable(file);
			if (ok === undefined) unchecked.push(file);
			else if (ok) usable.push(file);
		}
		if (unchecked.length > 0) void this.check(unchecked);
		return usable.sort((a, b) => a.path.localeCompare(b.path));
	}

	private async check(files: readonly TFile[]): Promise<void> {
		if (this.checking) return;
		this.checking = true;
		try {
			for (let i = 0; i < files.length; i += CHECK_BATCH) {
				await Promise.all(files.slice(i, i + CHECK_BATCH).map((f) => vaultIcons.load(f)));
				if (!this.containerEl.isConnected) return;
			}
		} finally {
			this.checking = false;
		}
		this.refresh();
	}

	/**
	 * Rebuilds the list. Runs getItems() again with the current query now, or
	 * on the next keystroke once the selection moved.
	 */
	private refresh(): void {
		this.items = null;
		if (!this.navigated) this.inputEl.dispatchEvent(new Event("input"));
	}
}
