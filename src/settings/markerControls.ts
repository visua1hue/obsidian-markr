// The controls of a marker row in settings: trigger and label inputs, icon
// button, color swatches with their reset button, hotkey button, and badge.
// MarkerEditor (markerEditor.ts) builds the rows and saves what they edit.

import { App, setIcon } from "obsidian";

import { customCommandId } from "../commands";
import { NOTICES, notify } from "../notices";
import { drawIcon, forgetIcon } from "../icons/vaultIcons";
import { autoBandColor } from "../theme/autoBand";
import { markerCssVars } from "../theme/cssVars";
import { drawPriorityGlyph } from "../theme/priorityGlyph";
import { openHotkeysFor, printHotkey } from "./internals";
import { editMode, type CustomMarkerDraft } from "./markerDraft";
import { IconPickerModal } from "./markerIconModal";
import { MAX_TRIGGER_LENGTH, type MarkerDef } from "./types";

/** themeTextColor() for the current settings render; undefined until read. */
let themeTextCache: string | null | undefined;

/** Call before each settings render, so a theme switch is picked up. */
export function forgetThemeTextColor(): void {
	themeTextCache = undefined;
}

/**
 * The theme's --text-normal as hex, shown in the icon color swatch while the
 * icon follows the theme. The color picker needs hex, so the variable is drawn
 * to a 1px canvas and read back; that also converts oklch and other formats.
 * Null if the canvas is unavailable.
 *
 * Read once per render: each read forces a style recalc and a canvas
 * readback, which cost about 0.5 ms per row with 150 markers.
 */
function themeTextColor(): string | null {
	if (themeTextCache !== undefined) return themeTextCache;
	const ctx = createEl("canvas", { attr: { width: 1, height: 1 } }).getContext("2d");
	if (!ctx) return (themeTextCache = null);
	ctx.fillStyle = getComputedStyle(activeDocument.body).getPropertyValue("--text-normal").trim() || "#000";
	ctx.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
	return (themeTextCache = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join(""));
}

/** Settings chips are a fixed square, so a long custom trigger shows its first
 *  character there; the full trigger is in the input beside it. */
function chipText(trigger: string): string {
	return Array.from(trigger)[0] ?? "";
}

/**
 * Builds a row's two lines of controls into `container`. Edits write to
 * `draft` and update the row's previews; `opts.onBlur` is called when an edit
 * should be saved.
 */
export function buildRowInputs(
	app: App,
	container: HTMLElement,
	draft: CustomMarkerDraft,
	opts: {
		disabled: boolean;
		badgeEl: HTMLElement | null;
		rowEl?: HTMLElement;
		onBlur: () => void;
		autofocus?: boolean;
	},
): { row1: HTMLElement; row2: HTMLElement; actions: HTMLElement } {
	const row1 = container.createDiv({ cls: "mr-settings-row1" });
	const row2 = container.createDiv({ cls: "mr-settings-row2" });
	// The row's buttons (lock, hotkey, delete): last on desktop, end of row 1
	// on phones (styles.css).
	const actions = container.createDiv({ cls: "mr-settings-actions" });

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
				forgetIcon(el);
				el.empty();
				el.addClass("mr-settings-creator-badge");
				el.removeClass("mr-colorized", "mr-badge-icon");
				el.removeAttribute("style");
			} else {
				el.removeClass("mr-settings-creator-badge");
				el.addClass("mr-colorized");
				applyColorVars(el);
				applyBadgeContent(el, draft.icon, chipText(draft.trigger) || "·");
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

		// Reset clears this mode's band and badge, in both modes. The icon color
		// is never reset. In dark mode the cleared slots fall back to the light
		// colors, or to automatic and no badge when light has none.
		const resettable = draft.bg !== undefined || draft.badgeBg !== undefined;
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
			draft.invalidTrigger = false;
			showInvalid();
			updatePreview();
		});
		triggerInput.addEventListener("blur", save);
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
			draft.invalidLabel = false;
			showInvalid();
		});
		labelInput.addEventListener("blur", save);
	}

	// The fields the last save rejected (draft.invalid*). A save flags them
	// before its first await, so they can be shown right after it starts.
	function showInvalid(): void {
		for (const [input, invalid] of [
			[triggerInput, draft.invalidTrigger === true],
			[labelInput, draft.invalidLabel === true],
		] as const) {
			input.toggleClass("mr-settings-input--invalid", invalid);
			if (invalid) input.setAttr("aria-invalid", "true");
			else input.removeAttribute("aria-invalid");
		}
	}
	function save(): void {
		opts.onBlur();
		showInvalid();
	}
	showInvalid();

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
			new IconPickerModal(app, (icon) => {
				draft.icon = icon;
				updateIconButton(iconBtn, icon);
				updatePreview();
				save();
			}).open();
		});
	}
	updateIconButton(iconBtn, draft.icon);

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
		/** Tooltip while empty, when the empty state has its own meaning. */
		emptyTooltip?: string;
	}) => {
		const { wrap, input } = createSwatch(cfg.tooltip);
		const sync = () => {
			const value = cfg.get();
			wrap.setAttribute(
				"aria-label",
				value === undefined && cfg.emptyTooltip !== undefined
					? cfg.emptyTooltip
					: swatchTooltip(cfg.tooltip, ...cfg.sources()),
			);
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
		emptyTooltip: "Background color, Automatic",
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
				"aria-label": "Reset background and badge",
				"data-tooltip-position": "top",
			},
		});
		setIcon(resetBtn, "rotate-ccw");
		resetBtn.addEventListener("click", () => {
			draft.bg = undefined;
			draft.badgeBg = undefined;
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

	return { row1, row2, actions };
}

function updateIconButton(btn: HTMLElement, iconId: string): void {
	btn.empty();
	if (iconId) {
		btn.removeClass("mr-settings-icon-btn--placeholder");
		// A vault icon whose file is missing shows a crossed-out image.
		drawIcon(btn, iconId, { missing: (el) => setIcon(el, "image-off") });
	} else {
		forgetIcon(btn);
		setIcon(btn, "squircle-dashed");
		btn.addClass("mr-settings-icon-btn--placeholder");
	}
}

/**
 * Opens the Hotkeys tab filtered to this marker's "Apply" command.
 * `currentLabel` gives the saved label, since the row may predate a rename and
 * the command name follows the saved one.
 */
export function buildHotkeyButton(
	app: App,
	container: HTMLElement,
	pluginId: string,
	marker: Extract<MarkerDef, { kind: "custom" }>,
	currentLabel: () => string,
): void {
	const hotkey = printHotkey(app, `${pluginId}:${customCommandId(marker.id)}`);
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
		if (!openHotkeysFor(app, `Apply "${currentLabel()}" marker`)) {
			notify(NOTICES.openHotkeys);
		}
	});
}

/** A marker's badge as saved, for the start of its settings row. */
export function buildMarkerBadge(marker: MarkerDef): HTMLElement {
	const badge = createSpan();
	badge.className = `mr-badge mr-badge--settings mr-colorized mr-badge-${marker.id}`;
	const badgeBg = marker.badgeBg ?? (marker.kind === "priority" ? "var(--mr-marker-bg)" : undefined);
	badge.setCssProps(markerCssVars(marker.color, badgeBg, marker.badgeBgDark));
	badge.setAttribute("aria-hidden", "true");
	if (marker.kind === "priority") {
		badge.addClass("mr-badge-drawn");
		badge.appendChild(drawPriorityGlyph(marker.id));
	} else {
		applyBadgeContent(badge, marker.icon ?? "", chipText(marker.trigger));
	}
	return badge;
}

function applyBadgeContent(
	badge: HTMLElement,
	icon: string,
	fallbackText: string,
): void {
	const showText = (el: HTMLElement) => {
		el.removeClass("mr-badge-icon");
		el.setText(fallbackText);
	};
	if (!icon) {
		forgetIcon(badge);
		showText(badge);
		return;
	}
	drawIcon(badge, icon, { drawn: (el) => el.addClass("mr-badge-icon"), missing: showText });
}
