import {
	App,
	FuzzyMatch,
	FuzzySuggestModal,
	Notice,
	Platform,
	Setting,
	getIcon,
	getIconIds,
	setIcon,
} from "obsidian";

import { customCommandId } from "../commands";
import type MarkrPlugin from "../main";
import { autoBandColor, type ThemeMode } from "../theme/autoBand";
import { markerCssVars } from "../theme/cssVars";
import { drawPriorityGlyph } from "../theme/priorityGlyph";
import { openHotkeysFor, printHotkey } from "./internals";
import {
	MAX_TRIGGER_LENGTH,
	makeTrigger,
	type ColorPair,
	type MarkerColor,
	type MarkerDef,
	type PluginSettings,
	type Trigger,
} from "./types";

// ── Types ──────────────────────────────────────────────────────────────────

/**
 * A row's editable values. The colors belong to `mode`, the mode Obsidian is in
 * while settings render: in light mode the marker's light colors, in dark mode
 * only its dark picks. `inherited` holds what an unset dark slot falls back to
 * (the light colors); it is empty in light mode.
 */
interface CustomMarkerDraft {
	trigger: string;
	label: string;
	icon: string;
	mode: ThemeMode;
	/** Undefined means inherited, else automatic. */
	bg?: string;
	/** Undefined means inherited, else the theme's text color. */
	fg?: string;
	badgeBg?: string;
	inherited: { bg?: string; fg?: string; badgeBg?: string };
}

interface CreatorRefs {
	rowEl: HTMLElement;
	previewEl: HTMLElement;
}

// ── Constants ──────────────────────────────────────────────────────────────

const DEFAULT_DRAFT: CustomMarkerDraft = {
	trigger: "",
	label: "",
	icon: "",
	mode: "light",
	// No fg: a new marker's icon follows the theme's text color until one is picked.
	inherited: {},
};

/**
 * The mode whose colors settings edit: the one Obsidian is in. Every window
 * carries the same theme class, so any focused one gives the answer.
 */
export function editMode(): ThemeMode {
	return activeDocument.body.hasClass("theme-dark") ? "dark" : "light";
}

const PRIORITY_ORDER: Record<
	Extract<MarkerDef, { kind: "priority" }>["id"],
	number
> = { p1: 1, p2: 2, p3: 3 };

/**
 * The theme's --text-normal as hex, shown in the icon color swatch while the
 * icon follows the theme. The color picker needs hex, so the variable is drawn
 * to a 1px canvas and read back; that also converts oklch and other formats.
 * Null if the canvas is unavailable.
 */
function themeTextColor(): string | null {
	const ctx = createEl("canvas", { attr: { width: 1, height: 1 } }).getContext("2d");
	if (!ctx) return null;
	ctx.fillStyle = getComputedStyle(activeDocument.body).getPropertyValue("--text-normal").trim() || "#000";
	ctx.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
	return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** A marker's light colors, the base every mode falls back to. */
function lightPair(color: MarkerColor): ColorPair {
	return color.kind === "single" ? color.value : color.light;
}

/** A color pair without bg/fg keys for unset colors, rather than undefined values. */
function definedPair(bg: string | undefined, fg: string | undefined): ColorPair {
	const pair: { bg?: string; fg?: string } = {};
	if (bg !== undefined) pair.bg = bg;
	if (fg !== undefined) pair.fg = fg;
	return pair;
}

// ── Marker list helpers ────────────────────────────────────────────────────

export function priorityMarkers(
	markers: readonly MarkerDef[],
): Extract<MarkerDef, { kind: "priority" }>[] {
	return markers
		.filter(
			(m): m is Extract<MarkerDef, { kind: "priority" }> =>
				m.kind === "priority",
		)
		.sort((a, b) => PRIORITY_ORDER[a.id] - PRIORITY_ORDER[b.id]);
}

export function customMarkers(
	markers: readonly MarkerDef[],
): Extract<MarkerDef, { kind: "custom" }>[] {
	return markers.filter(
		(m): m is Extract<MarkerDef, { kind: "custom" }> => m.kind === "custom",
	);
}

/** Settings chips are a fixed square, so a long custom trigger shows its first
 *  character there; the full trigger is in the input beside it. */
function chipText(trigger: string): string {
	return Array.from(trigger)[0] ?? "";
}

// ── Animation helper ───────────────────────────────────────────────────────

function animateOut(
	el: HTMLElement,
	cls: string,
	onDone: () => void,
): void {
	// height: auto can't transition, so pin the measured height first; the
	// second read commits it before the class starts the collapse.
	el.setCssProps({ height: `${el.offsetHeight}px` });
	void el.offsetHeight;
	el.addClass(cls);
	let done = false;
	const finish = () => {
		if (done) return;
		done = true;
		onDone();
	};
	el.addEventListener("transitionend", (e) => {
		if (e.propertyName === "opacity") finish();
	});
	window.setTimeout(finish, 160);
}

// ── Icon picker modal ──────────────────────────────────────────────────────

class IconPickerModal extends FuzzySuggestModal<string> {
	constructor(
		app: App,
		private readonly onSelect: (iconId: string) => void,
	) {
		super(app);
		this.setPlaceholder("Search icons…");
	}

	override getItems(): string[] {
		return ["(none)", ...getIconIds()];
	}

	override getItemText(item: string): string {
		return item === "(none)" ? "No icon" : item;
	}

	override renderSuggestion(
		item: FuzzyMatch<string>,
		el: HTMLElement,
	): void {
		el.addClass("mr-icon-suggestion");
		if (item.item === "(none)") {
			el.createSpan({ text: "No icon", cls: "mr-icon-suggestion-label" });
			return;
		}
		const preview = el.createSpan({ cls: "mr-icon-suggestion-preview" });
		setIcon(preview, item.item);
		el.createSpan({ text: item.item, cls: "mr-icon-suggestion-label" });
	}

	override onChooseItem(
		item: string,
		_evt: MouseEvent | KeyboardEvent,
	): void {
		this.onSelect(item === "(none)" ? "" : item);
	}
}

// ── MarkerEditor ───────────────────────────────────────────────────────────

// Rows are rebuilt on every settings render, so their listeners attach to the
// row elements and are collected with them. plugin.registerDomEvent would pin
// every discarded row in memory until the plugin unloads.
export class MarkerEditor {
	private creatorOpen = false;
	private creatorDraft: CustomMarkerDraft = { ...DEFAULT_DRAFT };
	private creatorRefs: CreatorRefs | null = null;

	constructor(
		private readonly app: App,
		private readonly plugin: MarkrPlugin,
		private readonly redisplay: () => void,
	) {}

	get isCreatorOpen(): boolean {
		return this.creatorOpen;
	}

	reset(): void {
		this.creatorRefs = null;
	}

	closeCreator(): void {
		// Fires from hide() when the tab closes with the creator still open.
		// The settings framework caches getSettingDefinitions()'s last result
		// and reuses it to redraw on the tab's next open — without a redisplay
		// here, that cache still holds the creator row and it reappears even
		// though isCreatorOpen is correctly false.
		this.creatorRefs?.rowEl.remove();
		this.creatorOpen = false;
		this.creatorDraft = { ...DEFAULT_DRAFT };
		this.creatorRefs = null;
		this.redisplay();
	}

	openCreator(): void {
		if (this.creatorOpen) return;
		this.creatorOpen = true;
		this.redisplay();
	}

	// ── Public: row configurators ──────────────────────────────────────────

	configurePrioritySetting(
		setting: Setting,
		marker: Extract<MarkerDef, { kind: "priority" }>,
	): Setting {
		setting.settingEl.addClass(
			"mr-settings-marker-row",
			"mr-settings-marker-row--priority",
			// Same per-level tint as the marked lines in notes (--mr-tint).
			`mr-line-${marker.id}`,
		);

		setting.nameEl.empty();
		setting.descEl.empty();
		setting.settingEl.setCssProps(markerCssVars(marker.color));
		setting.settingEl.addClass("mr-colorized");

		const draft = this.draftFromPriority(marker, editMode());
		const { row1 } = this.buildRowInputs(setting.controlEl, draft, {
			disabled: true,
			badgeEl: null,
			onBlur: () => {},
		});

		// Badge goes to row1 directly (skip updatePreview to preserve split-color dark mode)
		row1.prepend(this.buildMarkerBadge(marker));

		const lockEl = row1.createSpan({
			cls: "mr-settings-lock-icon",
			attr: { "aria-label": "Built-in marker", "data-tooltip-position": "top" },
		});
		setIcon(lockEl, "lock");

		return setting;
	}

	configureCustomSetting(
		setting: Setting,
		marker: Extract<MarkerDef, { kind: "custom" }>,
	): Setting {
		setting.settingEl.addClass(
			"mr-settings-marker-row",
			"mr-settings-marker-row--custom",
		);

		setting.nameEl.empty();
		setting.descEl.empty();

		const badgeEl = this.buildMarkerBadge(marker);
		const draft = this.draftFromMarker(marker, editMode());

		const { row1 } = this.buildRowInputs(setting.controlEl, draft, {
			disabled: false,
			badgeEl,
			rowEl: setting.settingEl,
			onBlur: () => { void this.saveOnBlur(marker.id, draft); },
		});

		// Phones rarely have a keyboard to press a hotkey with.
		if (!Platform.isPhone) this.buildHotkeyButton(row1, marker);

		const deleteBtn = row1.createEl("button", {
			cls: "clickable-icon extra-setting-button mr-settings-delete-btn",
			attr: { type: "button" },
		});
		setIcon(deleteBtn, "x");
		deleteBtn.addEventListener("click", () => {
			const removed = this.plugin.updateSettings(
				(settings: PluginSettings) => ({
					...settings,
					markers: settings.markers.filter((e) => e.id !== marker.id),
				}),
			);
			animateOut(
				setting.settingEl,
				"mr-settings-marker-row--removing",
				() => {
					setting.settingEl.remove();
					// Resync the framework's settingItems cache (search index,
					// predicate re-evaluation) once removal is actually persisted —
					// deferred until after the fade so it doesn't cut the animation short.
					void removed.then(() => this.redisplay());
				},
			);
		});

		return setting;
	}

	configureCreatorSetting(setting: Setting): Setting {
		setting.settingEl.addClass(
			"mr-settings-marker-row",
			"mr-settings-marker-row--custom",
			"mr-settings-marker-row--creator",
		);

		setting.nameEl.empty();
		setting.descEl.empty();

		const badgeEl = createSpan();
		badgeEl.className = "mr-badge mr-badge--settings mr-settings-creator-badge";
		badgeEl.setAttribute("aria-hidden", "true");

		// A new marker's colors are its base for both modes, whichever mode it
		// is created in; only existing markers get dark-only picks.
		this.creatorDraft.mode = "light";
		const { row1 } = this.buildRowInputs(setting.controlEl, this.creatorDraft, {
			disabled: false,
			badgeEl,
			rowEl: setting.settingEl,
			onBlur: () => { void this.maybeCommitCreator(); },
			autofocus: true,
		});

		const cancelBtn = row1.createEl("button", {
			cls: "clickable-icon extra-setting-button mr-settings-delete-btn",
			attr: { type: "button" },
		});
		setIcon(cancelBtn, "x");
		cancelBtn.addEventListener("click", () => {
			this.cancelCreatorInPlace(setting.settingEl);
		});

		this.creatorRefs = { rowEl: setting.settingEl, previewEl: badgeEl };

		return setting;
	}

	// ── Private: hotkey button ─────────────────────────────────────────────

	/** Opens the Hotkeys tab filtered to this marker's "Apply" command. */
	private buildHotkeyButton(
		container: HTMLElement,
		marker: Extract<MarkerDef, { kind: "custom" }>,
	): void {
		const hotkey = printHotkey(
			this.app,
			`${this.plugin.manifest.id}:${customCommandId(marker.id)}`,
		);
		const tooltip = hotkey ? `Hotkey: ${hotkey}` : "Set hotkey";
		const btn = container.createEl("button", {
			cls: "clickable-icon extra-setting-button mr-settings-hotkey-btn",
			attr: {
				type: "button",
				"aria-label": tooltip,
				"data-tooltip-position": "top",
			},
		});
		btn.toggleClass("is-set", hotkey.length > 0);
		setIcon(btn, "settings");
		btn.addEventListener("click", () => {
			// The row may predate a rename; the command name follows the saved label.
			const label =
				customMarkers(this.plugin.settings.markers).find(
					(m) => m.id === marker.id,
				)?.label ?? marker.label;
			if (!openHotkeysFor(this.app, `Apply "${label}" marker`)) {
				new Notice("Open the hotkey settings to assign one.");
			}
		});
	}

	// ── Private: row inputs ────────────────────────────────────────────────

	private buildRowInputs(
		container: HTMLElement,
		draft: CustomMarkerDraft,
		opts: {
			disabled: boolean;
			badgeEl: HTMLElement | null;
			rowEl?: HTMLElement;
			onBlur: () => void;
			autofocus?: boolean;
		},
	): { row1: HTMLElement; row2: HTMLElement } {
		const row1 = container.createDiv({ cls: "mr-settings-row1" });
		const row2 = container.createDiv({ cls: "mr-settings-row2" });

		// Forward-declared so updatePreview closure can reference them.
		let iconBtn!: HTMLButtonElement;
		let resetBtn: HTMLButtonElement | null = null;

		// The colors in use in the current mode: this mode's own picks, else the
		// inherited ones. A single color is enough, since the preview only shows
		// the current mode.
		const shown = () => ({
			bg: draft.bg ?? draft.inherited.bg,
			fg: draft.fg ?? draft.inherited.fg,
			badgeBg: draft.badgeBg ?? draft.inherited.badgeBg,
		});

		// Both badge slots get the shown color, overriding a saved dark one the
		// badge was built with. setCssProps only adds keys, so a cleared badge
		// color must be removed explicitly.
		const applyColorVars = (el: HTMLElement) => {
			const { bg, fg, badgeBg } = shown();
			el.setCssProps(markerCssVars({ kind: "single", value: { bg, fg } }, badgeBg, badgeBg));
			if (badgeBg === undefined) {
				el.style.removeProperty("--mr-badge-bg-light");
				el.style.removeProperty("--mr-badge-bg-dark");
			}
		};

		const updatePreview = () => {
			// Badge
			const el = opts.badgeEl;
			if (el) {
				const hasContent = draft.trigger.trim().length > 0 || draft.icon.length > 0;
				if (!hasContent) {
					el.empty();
					el.addClass("mr-settings-creator-badge");
					el.removeClass("mr-colorized", "mr-badge-icon");
					el.removeAttribute("style");
				} else {
					el.removeClass("mr-settings-creator-badge");
					el.addClass("mr-colorized");
					applyColorVars(el);
					this.applyBadgeContent(el, draft.icon, chipText(draft.trigger) || "·");
				}
			}

			// Icon button — show icon in the marker's own color when set
			if (!opts.disabled) {
				if (draft.icon) {
					applyColorVars(iconBtn);
					iconBtn.addClass("mr-colorized");
				} else {
					iconBtn.removeAttribute("style");
					iconBtn.removeClass("mr-colorized");
				}
			}

			// Row background tint. An empty draft.bg resolves to the automatic band.
			if (opts.rowEl) {
				applyColorVars(opts.rowEl);
				opts.rowEl.addClass("mr-colorized");
			}

			// Light mode resets band and badge; dark mode drops every dark pick,
			// the icon color included, so the marker uses its light colors again.
			const resettable =
				draft.bg !== undefined ||
				draft.badgeBg !== undefined ||
				(draft.mode === "dark" && draft.fg !== undefined);
			resetBtn?.toggleClass("mr-settings-color-reset--hidden", !resettable);
		};

		// ── Row 1: badge (if provided) + trigger + label ──────────────────────

		if (opts.badgeEl) row1.appendChild(opts.badgeEl);

		const triggerInput = row1.createEl("input", {
			cls: "mr-settings-input mr-settings-input--trigger",
			attr: {
				type: "text",
				placeholder: "!",
				"aria-label": "Trigger",
				maxlength: String(MAX_TRIGGER_LENGTH),
			},
		});
		triggerInput.value = draft.trigger;
		if (opts.disabled) {
			triggerInput.disabled = true;
		} else {
			triggerInput.addEventListener("input", () => {
				draft.trigger = triggerInput.value;
				updatePreview();
			});
			triggerInput.addEventListener("blur", opts.onBlur);
		}

		const labelInput = row1.createEl("input", {
			cls: "mr-settings-input mr-settings-input--label",
			attr: { type: "text", placeholder: "Label", "aria-label": "Label" },
		});
		labelInput.value = draft.label;
		if (opts.disabled) {
			labelInput.disabled = true;
		} else {
			labelInput.addEventListener("input", () => {
				draft.label = labelInput.value;
			});
			labelInput.addEventListener("blur", opts.onBlur);
		}

		if (opts.autofocus) {
			window.requestAnimationFrame(() => triggerInput.focus());
		}

		// ── Row 2: icon picker + color swatches ────────────────────────────────

		iconBtn = row2.createEl("button", {
			cls: "mr-settings-icon-btn",
			attr: { type: "button", "aria-label": "Custom icon", "data-tooltip-position": "top" },
		});
		if (opts.disabled) {
			iconBtn.disabled = true;
		} else {
			iconBtn.addEventListener("click", () => {
				new IconPickerModal(this.app, (icon) => {
					draft.icon = icon;
					this.updateIconButton(iconBtn, icon);
					updatePreview();
					opts.onBlur();
				}).open();
			});
		}
		this.updateIconButton(iconBtn, draft.icon);

		// ── Color swatches: icon color, band, badge ──────────────────────────
		// Band and badge are optional. An empty band is automatic (a pastel of
		// the icon color), an empty badge has no background. One reset button
		// after the swatches empties both.

		// In dark mode a slot without its own color shows the light one. The
		// swatch shows that color as is, and the tooltip says where it comes from.
		const swatchTooltip = (tooltip: string, own: string | undefined, inherited: string | undefined) =>
			own === undefined && inherited !== undefined ? `${tooltip}, from Light Mode` : tooltip;

		const createSwatch = (tooltip: string) => {
			const wrap = row2.createDiv({
				cls: "mr-settings-color-wrap",
				attr: { "aria-label": tooltip, "data-tooltip-position": "top" },
			});
			const input = wrap.createEl("input", {
				cls: "mr-settings-input--color",
				attr: { type: "color" },
			});
			if (opts.disabled) {
				input.disabled = true;
				wrap.addClass("is-disabled");
			}
			return { wrap, input };
		};

		const optionalSwatch = (cfg: {
			tooltip: string;
			get: () => string | undefined;
			set: (value: string) => void;
			/** Swatch class for the empty state. */
			emptyClass: string;
			/** Picker start value while empty. */
			emptyValue: () => string;
			/** This mode's own color and the inherited one, for the tooltip. */
			sources: () => [string | undefined, string | undefined];
		}) => {
			const { wrap, input } = createSwatch(cfg.tooltip);
			const sync = () => {
				const value = cfg.get();
				wrap.setAttribute("aria-label", swatchTooltip(cfg.tooltip, ...cfg.sources()));
				wrap.toggleClass(cfg.emptyClass, value === undefined);
				input.value = value ?? cfg.emptyValue();
				// The automatic band previews its computed color as an inner ring,
				// or the grey fallback while "Automatic background tint" is off.
				wrap.setCssProps({
					"--mr-swatch-preview":
						value === undefined ? `var(--mr-auto-tint, ${input.value})` : input.value,
				});
			};
			sync();
			if (!opts.disabled) {
				input.addEventListener("input", () => {
					cfg.set(input.value);
					sync();
					updatePreview();
				});
				input.addEventListener("blur", opts.onBlur);
			}
			return { input, sync };
		};

		const fgSwatch = createSwatch("Marker color");
		const syncFg = () => {
			fgSwatch.input.value = shown().fg ?? themeTextColor() ?? "#000000";
			fgSwatch.wrap.setAttribute(
				"aria-label",
				swatchTooltip("Marker color", draft.fg, draft.inherited.fg),
			);
		};
		syncFg();
		if (!opts.disabled) {
			fgSwatch.input.addEventListener("input", () => {
				draft.fg = fgSwatch.input.value;
				syncFg();
				// An automatic band follows the icon color.
				band.sync();
				updatePreview();
			});
			fgSwatch.input.addEventListener("blur", opts.onBlur);
		}

		const band = optionalSwatch({
			tooltip: "Background color",
			get: () => shown().bg,
			set: (value) => { draft.bg = value; },
			emptyClass: "mr-settings-color-wrap--auto",
			// The mode on screen, which for the creator row can differ from draft.mode.
			emptyValue: () => autoBandColor(shown().fg, editMode()),
			sources: () => [draft.bg, draft.inherited.bg],
		});

		const badge = optionalSwatch({
			tooltip: "Badge color",
			get: () => shown().badgeBg,
			set: (value) => { draft.badgeBg = value; },
			emptyClass: "mr-settings-color-wrap--unset",
			emptyValue: () => "#ffffff",
			sources: () => [draft.badgeBg, draft.inherited.badgeBg],
		});

		if (!opts.disabled) {
			// Hidden by updatePreview while both colors are already empty.
			resetBtn = row2.createEl("button", {
				cls: "clickable-icon extra-setting-button mr-settings-color-reset",
				attr: {
					type: "button",
					"aria-label":
						draft.mode === "dark" ? "Reset dark mode colors" : "Reset background and badge",
					"data-tooltip-position": "top",
				},
			});
			setIcon(resetBtn, "rotate-ccw");
			resetBtn.addEventListener("click", () => {
				draft.bg = undefined;
				draft.badgeBg = undefined;
				if (draft.mode === "dark") draft.fg = undefined;
				syncFg();
				band.sync();
				badge.sync();
				updatePreview();
				// The button hides once both are empty; keep keyboard focus in the row.
				band.input.focus();
				opts.onBlur();
			});
		}

		// Initialise preview state on first render
		updatePreview();

		return { row1, row2 };
	}

	private updateIconButton(btn: HTMLElement, iconId: string): void {
		btn.empty();
		if (iconId) {
			setIcon(btn, iconId);
			btn.removeClass("mr-settings-icon-btn--placeholder");
		} else {
			setIcon(btn, "squircle-dashed");
			btn.addClass("mr-settings-icon-btn--placeholder");
		}
	}

	// ── Private: badge ─────────────────────────────────────────────────────

	private buildMarkerBadge(marker: MarkerDef): HTMLElement {
		const badge = createSpan();
		badge.className = `mr-badge mr-badge--settings mr-colorized mr-badge-${marker.id}`;
		const badgeBg = marker.badgeBg ?? (marker.kind === "priority" ? "var(--mr-marker-bg)" : undefined);
		badge.setCssProps(markerCssVars(marker.color, badgeBg, marker.badgeBgDark));
		badge.setAttribute("aria-hidden", "true");
		if (marker.kind === "priority") {
			badge.addClass("mr-badge-drawn");
			badge.appendChild(drawPriorityGlyph(marker.id));
		} else {
			this.applyBadgeContent(badge, marker.icon ?? "", marker.trigger);
		}
		return badge;
	}

	private applyBadgeContent(
		badge: HTMLElement,
		icon: string,
		fallbackText: string,
	): void {
		badge.empty();
		if (icon) {
			const iconEl = getIcon(icon);
			if (iconEl) {
				badge.addClass("mr-badge-icon");
				badge.appendChild(iconEl);
				return;
			}
		}
		badge.removeClass("mr-badge-icon");
		badge.textContent = fallbackText;
	}

	// ── Private: creator ───────────────────────────────────────────────────

	private cancelCreatorInPlace(rowEl: HTMLElement): void {
		this.creatorRefs = null;
		this.creatorOpen = false;
		this.creatorDraft = { ...DEFAULT_DRAFT };
		animateOut(
			rowEl,
			"mr-settings-marker-row--removing",
			() => {
				rowEl.remove();
				// Resync the framework's cached settingItems (see closeCreator());
				// deferred until after the fade so it doesn't cut it short.
				this.redisplay();
			},
		);
	}

	// ── Private: data operations ───────────────────────────────────────────

	private async saveOnBlur(
		markerId: string,
		draft: CustomMarkerDraft,
	): Promise<void> {
		if (!draft.trigger.trim() || !draft.label.trim()) return;

		const marker = customMarkers(this.plugin.settings.markers).find(
			(m) => m.id === markerId,
		);
		if (!marker) return;
		if (this.isDraftEqual(draft, this.draftFromMarker(marker, draft.mode))) return;

		const parsed = this.parseDraft(draft);
		if (!parsed) return;

		if (this.hasTriggerConflict(parsed.trigger, markerId)) {
			new Notice(`Trigger "${parsed.trigger}" is already in use.`);
			return;
		}

		await this.plugin.updateSettings((settings: PluginSettings) => ({
			...settings,
			markers: settings.markers.map((e) =>
				e.kind === "custom" && e.id === markerId
					? {
							...e,
							trigger: parsed.trigger,
							label: parsed.label,
							icon: parsed.icon,
							color: this.colorFromDraft(draft, marker.color),
							...this.badgeFromDraft(draft),
						}
					: e,
			),
		}));
	}

	private async maybeCommitCreator(): Promise<void> {
		if (!this.creatorDraft.trigger.trim() || !this.creatorDraft.label.trim()) return;

		const parsed = this.parseDraft(this.creatorDraft);
		if (!parsed) return;

		if (this.hasTriggerConflict(parsed.trigger)) {
			new Notice(`Trigger "${parsed.trigger}" is already in use.`);
			return;
		}

		const marker: Extract<MarkerDef, { kind: "custom" }> = {
			kind: "custom",
			id: this.nextCustomId(),
			trigger: parsed.trigger,
			label: parsed.label,
			color: this.colorFromDraft(this.creatorDraft),
			icon: parsed.icon,
			...this.badgeFromDraft(this.creatorDraft),
		};

		await this.plugin.updateSettings((settings: PluginSettings) => ({
			...settings,
			markers: [...settings.markers, marker],
		}));

		this.creatorOpen = false;
		this.creatorDraft = { ...DEFAULT_DRAFT };
		this.creatorRefs = null;
		this.redisplay();
	}

	// ── Private: draft utilities ───────────────────────────────────────────

	private parseDraft(
		draft: CustomMarkerDraft,
	): { trigger: Trigger; label: string; icon: string | null } | null {
		const triggerText = draft.trigger.trim();
		const label = draft.label.trim();
		const icon = draft.icon.trim();

		let trigger: Trigger;
		try {
			trigger = makeTrigger(triggerText);
		} catch (e) {
			new Notice(e instanceof Error ? e.message : "Invalid trigger.");
			return null;
		}

		if (!label) {
			new Notice("Label is required.");
			return null;
		}

		return { trigger, label, icon: icon.length > 0 ? icon : null };
	}

	private draftFromMarker(
		marker: Extract<MarkerDef, { kind: "custom" }>,
		mode: ThemeMode,
	): CustomMarkerDraft {
		const light = lightPair(marker.color);
		const base = {
			trigger: marker.trigger,
			label: marker.label,
			icon: marker.icon ?? "",
			mode,
		};
		if (mode === "light") {
			return { ...base, bg: light.bg, fg: light.fg, badgeBg: marker.badgeBg, inherited: {} };
		}
		const dark = marker.color.kind === "split" ? marker.color.dark : {};
		return {
			...base,
			bg: dark.bg,
			fg: dark.fg,
			badgeBg: marker.badgeBgDark,
			inherited: { bg: light.bg, fg: light.fg, badgeBg: marker.badgeBg },
		};
	}

	/** Display only (priority rows are read-only): the colors in use in `mode`. */
	private draftFromPriority(
		marker: Extract<MarkerDef, { kind: "priority" }>,
		mode: ThemeMode,
	): CustomMarkerDraft {
		const light = lightPair(marker.color);
		const colors =
			mode === "dark" && marker.color.kind === "split"
				? { bg: marker.color.dark.bg ?? light.bg, fg: marker.color.dark.fg ?? light.fg }
				: light;
		return {
			trigger: marker.trigger,
			label: marker.label,
			icon: "",
			mode,
			bg: colors.bg,
			fg: colors.fg,
			badgeBg: (mode === "dark" ? marker.badgeBgDark : undefined) ?? marker.badgeBg ?? colors.bg,
			inherited: {},
		};
	}

	/**
	 * The marker color after an edit in `draft.mode`. The other mode's colors are
	 * kept from `original`. Dark picks are stored as a split color; once none are
	 * left the color goes back to single, so markers never edited in dark mode
	 * keep their original shape.
	 */
	private colorFromDraft(
		draft: CustomMarkerDraft,
		original?: MarkerColor,
	): MarkerColor {
		const edited = definedPair(draft.bg, draft.fg);
		const light = draft.mode === "light" ? edited : original ? lightPair(original) : {};
		const dark =
			draft.mode === "dark" ? edited : original?.kind === "split" ? original.dark : {};
		if (dark.bg === undefined && dark.fg === undefined) {
			return { kind: "single", value: light };
		}
		return { kind: "split", light, dark };
	}

	/** The badge field `draft.mode` edits. The other mode's is left as saved. */
	private badgeFromDraft(draft: CustomMarkerDraft): { badgeBg?: string } | { badgeBgDark?: string } {
		return draft.mode === "dark" ? { badgeBgDark: draft.badgeBg } : { badgeBg: draft.badgeBg };
	}

	private isDraftEqual(a: CustomMarkerDraft, b: CustomMarkerDraft): boolean {
		return (
			a.trigger === b.trigger &&
			a.label === b.label &&
			a.icon === b.icon &&
			a.bg === b.bg &&
			a.fg === b.fg &&
			a.badgeBg === b.badgeBg
		);
	}

	private hasTriggerConflict(trigger: Trigger, ignoreId?: string): boolean {
		for (const marker of this.plugin.settings.markers) {
			if (ignoreId && marker.id === ignoreId) continue;
			if (marker.kind === "priority" && !this.plugin.settings.priority.enabled)
				continue;
			if (marker.trigger === trigger) return true;
		}
		return false;
	}

	private nextCustomId(): string {
		return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	}
}
