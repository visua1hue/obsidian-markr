import { App, Notice, Platform, Setting, setIcon } from "obsidian";

import type MarkrPlugin from "../main";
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

		setting.nameEl.empty();
		setting.descEl.empty();

		const badgeEl = buildMarkerBadge(marker);
		const draft = draftFromMarker(marker, editMode());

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
			autofocus: true,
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

		return setting;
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
		// This row didn't pick another icon: keep the one saved now, which a
		// file rename may have changed since the row was built.
		if (draft.icon === draft.savedIcon) draft.icon = draft.savedIcon = marker.icon ?? "";
		if (isDraftEqual(draft, draftFromMarker(marker, draft.mode))) return;

		const parsed = parseDraft(draft);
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
							color: colorFromDraft(draft, marker.color),
							...badgeFromDraft(draft),
						}
					: e,
			),
		}));
		draft.savedIcon = parsed.icon ?? "";
	}

	private async maybeCommitCreator(): Promise<void> {
		if (!this.creatorDraft.trigger.trim() || !this.creatorDraft.label.trim()) return;

		const parsed = parseDraft(this.creatorDraft);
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
