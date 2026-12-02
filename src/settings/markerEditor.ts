import { App, Platform, Setting, setIcon } from "obsidian";

import type MarkrPlugin from "../main";
import { NOTICES, notify } from "../notices";
import { markerCssVars } from "../theme/cssVars";
import {
	buildHotkeyButton,
	buildMarkerBadge,
	buildRowInputs,
	forgetThemeTextColor,
} from "./markerControls";
import {
	DEFAULT_DRAFT,
	badgeFromDraft,
	colorFromDraft,
	draftFromMarker,
	draftFromPriority,
	editMode,
	isDraftEqual,
	parseDraft,
	type CustomMarkerDraft,
} from "./markerDraft";
import type { MarkerDef, PluginSettings, Trigger } from "./types";

interface CreatorRefs {
	rowEl: HTMLElement;
	previewEl: HTMLElement;
}

const PRIORITY_ORDER: Record<
	Extract<MarkerDef, { kind: "priority" }>["id"],
	number
> = { p1: 1, p2: 2, p3: 3 };

/** On each custom row: its marker id, to find the row after a redraw. */
export const MARKER_ID_ATTR = "data-marker-id";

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

/**
 * Puts custom markers in the order of `ids`. Custom markers missing from `ids`,
 * such as one created since, follow in their saved order; ids without a marker,
 * such as a deleted one, are skipped. Priority markers keep their array slots,
 * wherever a hand edit put them. Null when custom ids repeat (only a hand edit
 * does that), since an order by id can't tell those markers apart.
 */
export function orderCustomMarkers(
	markers: readonly MarkerDef[],
	ids: readonly string[],
): MarkerDef[] | null {
	const custom = customMarkers(markers);
	const byId = new Map(custom.map((m) => [m.id, m]));
	if (byId.size !== custom.length) return null;
	const listed = new Set(ids);
	const ordered: MarkerDef[] = [];
	for (const id of ids) {
		const marker = byId.get(id);
		if (marker) ordered.push(marker);
	}
	ordered.push(...custom.filter((m) => !listed.has(m.id)));
	let next = 0;
	return markers.map((m) => (m.kind === "custom" ? ordered[next++]! : m));
}

// ── Draft validation flags ─────────────────────────────────────────────────

function clearInvalid(draft: CustomMarkerDraft): void {
	draft.invalidTrigger = false;
	draft.invalidLabel = false;
}

/** Flags an empty trigger or label, with a notice for each. True when one is empty. */
function rejectEmpty(draft: CustomMarkerDraft): boolean {
	draft.invalidTrigger = !draft.trigger.trim();
	draft.invalidLabel = !draft.label.trim();
	if (draft.invalidTrigger) notify(NOTICES.triggerRequired);
	if (draft.invalidLabel) notify(NOTICES.labelRequired);
	return draft.invalidTrigger || draft.invalidLabel;
}

// ── Animation helper ───────────────────────────────────────────────────────

function animateOut(
	el: HTMLElement,
	cls: string,
	onDone: () => void,
): void {
	// height: auto can't transition, so pin the measured height first; the
	// second read commits it before the class starts the collapse. A variable,
	// not an inline height, so the collapse rule wins without !important.
	el.setCssProps({ "--mr-row-height": `${el.offsetHeight}px` });
	el.addClass("mr-settings-marker-row--pinned");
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

// ── MarkerEditor ───────────────────────────────────────────────────────────

// Rows are rebuilt on every settings render, so their listeners attach to the
// row elements and are collected with them. plugin.registerDomEvent would pin
// every discarded row in memory until the plugin unloads.
export class MarkerEditor {
	private creatorOpen = false;
	/**
	 * Set on open, cleared by the creator's first render. Later redraws, such
	 * as after a reorder, leave focus where it is.
	 */
	private focusCreator = false;
	private creatorDraft: CustomMarkerDraft = { ...DEFAULT_DRAFT };
	/**
	 * Row edits that couldn't be saved yet, such as an empty or taken label, by
	 * marker id. A redraw (after a reorder or a delete) shows them again instead
	 * of the saved values. Cleared when the tab closes.
	 */
	private readonly unsavedDrafts = new Map<string, CustomMarkerDraft>();
	private creatorRefs: CreatorRefs | null = null;

	constructor(
		private readonly app: App,
		private readonly plugin: MarkrPlugin,
		private readonly redisplay: () => void,
	) {}

	get isCreatorOpen(): boolean {
		return this.creatorOpen;
	}

	/** Called when the tab closes: unsaved row edits are given up, as before. */
	discardUnsavedDrafts(): void {
		this.unsavedDrafts.clear();
	}

	/** Called at the start of every settings render. */
	reset(): void {
		this.creatorRefs = null;
		forgetThemeTextColor();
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
		this.focusCreator = true;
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

		const draft = draftFromPriority(marker, editMode());
		const { row1, actions } = buildRowInputs(this.app, setting.controlEl, draft, {
			disabled: true,
			badgeEl: null,
			onBlur: () => {},
		});

		// Badge goes to row1 directly (skip updatePreview to preserve split-color dark mode)
		row1.prepend(buildMarkerBadge(marker));

		const lockEl = actions.createSpan({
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
		setting.settingEl.setAttr(MARKER_ID_ATTR, marker.id);

		setting.nameEl.empty();
		setting.descEl.empty();

		const badgeEl = buildMarkerBadge(marker);
		const mode = editMode();
		const unsaved = this.unsavedDrafts.get(marker.id);
		// An unsaved edit holds the colors of the mode it was made in.
		const draft = unsaved?.mode === mode ? unsaved : draftFromMarker(marker, mode);
		if (draft !== unsaved) this.unsavedDrafts.delete(marker.id);

		const { actions } = buildRowInputs(this.app, setting.controlEl, draft, {
			disabled: false,
			badgeEl,
			rowEl: setting.settingEl,
			onBlur: () => { void this.saveOnBlur(marker.id, draft); },
		});

		// Phones rarely have a keyboard to press a hotkey with.
		if (!Platform.isPhone) {
			buildHotkeyButton(this.app, actions, this.plugin.manifest.id, marker, () =>
				customMarkers(this.plugin.settings.markers).find((m) => m.id === marker.id)
					?.label ?? marker.label,
			);
		}

		const deleteBtn = actions.createEl("button", {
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
		const { actions } = buildRowInputs(this.app, setting.controlEl, this.creatorDraft, {
			disabled: false,
			badgeEl,
			rowEl: setting.settingEl,
			onBlur: () => { void this.maybeCommitCreator(); },
			autofocus: this.focusCreator,
		});

		const cancelBtn = actions.createEl("button", {
			cls: "clickable-icon extra-setting-button mr-settings-delete-btn",
			attr: { type: "button" },
		});
		setIcon(cancelBtn, "x");
		cancelBtn.addEventListener("click", () => {
			this.cancelCreatorInPlace(setting.settingEl);
		});

		this.creatorRefs = { rowEl: setting.settingEl, previewEl: badgeEl };
		this.focusCreator = false;

		return setting;
	}

	/**
	 * Saves a move in the custom marker list and returns whether it saved.
	 * `shownIds` are the custom marker ids in the order the list shows them,
	 * which `from` and `to` index. The move is applied by id, so a marker
	 * created or deleted since that render doesn't shift it onto another one.
	 * Saves through updateSettingsSoon: Alt+arrow repeats while held.
	 */
	reorderCustom(shownIds: readonly string[], from: number, to: number): boolean {
		const movedId = shownIds[from];
		if (movedId === undefined || to < 0 || to >= shownIds.length || from === to) {
			return false;
		}
		const ids = shownIds.filter((id) => id !== movedId);
		ids.splice(to, 0, movedId);
		const markers = orderCustomMarkers(this.plugin.settings.markers, ids);
		const stillSaved = customMarkers(this.plugin.settings.markers).some(
			(m) => m.id === movedId,
		);
		if (!markers || !stillSaved) return false;
		this.plugin.updateSettingsSoon((settings: PluginSettings) => ({ ...settings, markers }));
		return true;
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
		const marker = customMarkers(this.plugin.settings.markers).find(
			(m) => m.id === markerId,
		);
		if (!marker) {
			this.unsavedDrafts.delete(markerId);
			return;
		}
		// This row didn't pick another icon: keep the one saved now, which a
		// file rename may have changed since the row was built.
		if (draft.icon === draft.savedIcon) draft.icon = draft.savedIcon = marker.icon ?? "";
		clearInvalid(draft);
		if (isDraftEqual(draft, draftFromMarker(marker, draft.mode))) {
			this.unsavedDrafts.delete(markerId);
			return;
		}
		// Kept until the save below succeeds; every return before it leaves the
		// edit unsaved.
		this.unsavedDrafts.set(markerId, draft);
		if (rejectEmpty(draft)) return;

		const parsed = parseDraft(draft);
		if (!parsed) return;

		const usedBy = this.triggerOwner(parsed.trigger, markerId);
		if (usedBy) {
			notify(NOTICES.triggerInUse(parsed.trigger, usedBy.label));
			draft.invalidTrigger = true;
			return;
		}
		// Only a changed label is checked, so markers that already share one
		// from before labels had to differ still save their other edits.
		if (parsed.label !== marker.label && !this.isLabelFree(parsed.label, markerId)) {
			draft.invalidLabel = true;
			return;
		}

		// updateSettings changes settings before its first await, so the draft
		// is saved from here on, also for a redraw before the write finishes.
		const saved = this.plugin.updateSettings((settings: PluginSettings) => ({
			...settings,
			markers: settings.markers.map((e) =>
				e.kind === "custom" && e.id === markerId
					? {
							...e,
							trigger: parsed.trigger,
							label: parsed.label,
							icon: parsed.icon,
							color: colorFromDraft(draft, marker.color),
							...badgeFromDraft(draft),
						}
					: e,
			),
		}));
		this.unsavedDrafts.delete(markerId);
		await saved;
		draft.savedIcon = parsed.icon ?? "";
	}

	private async maybeCommitCreator(): Promise<void> {
		const draft = this.creatorDraft;
		const hasTrigger = draft.trigger.trim() !== "";
		const hasLabel = draft.label.trim() !== "";
		// Half-filled: mark the empty field without a notice. styles.css
		// hides the border while that field has focus.
		draft.invalidTrigger = hasLabel && !hasTrigger;
		draft.invalidLabel = hasTrigger && !hasLabel;
		if (!hasTrigger || !hasLabel) return;

		const parsed = parseDraft(draft);
		if (!parsed) return;

		const usedBy = this.triggerOwner(parsed.trigger);
		if (usedBy) {
			notify(NOTICES.triggerInUse(parsed.trigger, usedBy.label));
			draft.invalidTrigger = true;
			return;
		}
		if (!this.isLabelFree(parsed.label)) {
			draft.invalidLabel = true;
			return;
		}

		const marker: Extract<MarkerDef, { kind: "custom" }> = {
			kind: "custom",
			id: this.nextCustomId(),
			trigger: parsed.trigger,
			label: parsed.label,
			color: colorFromDraft(this.creatorDraft),
			icon: parsed.icon,
			...badgeFromDraft(this.creatorDraft),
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

	/** The other marker using `trigger`, if any. Built-ins count only while on. */
	private triggerOwner(trigger: Trigger, ignoreId?: string): MarkerDef | undefined {
		return this.plugin.settings.markers.find(
			(marker) =>
				marker.id !== ignoreId &&
				(marker.kind === "custom" || this.plugin.settings.priority.enabled) &&
				marker.trigger === trigger,
		);
	}

	/**
	 * Whether no other marker has `label`, else false after a notice. Labels
	 * name the marker's command and its autocomplete entry, which both match
	 * without case, so "Todo" and "todo" count as the same label. Built-in
	 * labels count even while priority markers are off and their rows are
	 * hidden: their commands stay.
	 */
	private isLabelFree(label: string, ignoreId?: string): boolean {
		const wanted = label.toLowerCase();
		const taken = this.plugin.settings.markers.find(
			(marker) => marker.id !== ignoreId && marker.label.toLowerCase() === wanted,
		);
		if (!taken) return true;
		notify(taken.kind === "priority" ? NOTICES.labelReserved(label) : NOTICES.labelInUse(label));
		return false;
	}

	private nextCustomId(): string {
		return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	}
}
