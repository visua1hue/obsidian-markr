import {
	App,
	ExtraButtonComponent,
	Notice,
	PluginSettingTab,
	Setting,
	type SettingDefinitionItem,
	type SettingGroupItem,
} from "obsidian";
import type MarkrPlugin from "../main";
import { editMode } from "./markerDraft";
import {
	MARKER_ID_ATTR,
	MarkerEditor,
	customMarkers,
	priorityMarkers,
} from "./markerEditor";
import { openSettingsTab } from "./internals";
import { autocompleteKeyError, type PluginSettings } from "./types";

const MARKERS_GROUP_CLS = "mr-markers-group";
/**
 * On the groups below the built-in rows: the custom marker list and the
 * creator. styles.css joins them to the group above.
 */
const MARKERS_CONTINUED_CLS = "mr-markers-continued";
/** On the custom marker list, whose rows have a drag handle. */
const MARKERS_LIST_CLS = "mr-markers-list";
/** On the Autocomplete key row: no divider above it, a one-character field. */
const KEY_ROW_CLS = "mr-setting-joined";
/** The key row's description, which shows its validation error in place. */
const KEY_DESC_CLS = "mr-autocomplete-key-desc";
const AUTOCOMPLETE_KEY_DESC = "Keep typing to filter. Default ;";

export class MarkrSettingTab extends PluginSettingTab {
	plugin: MarkrPlugin;
	private readonly editor: MarkerEditor;
	/**
	 * A drag handle is pressed. Obsidian takes a drag's start index from the
	 * rows shown at pointerdown but calls the onReorder of the latest render
	 * at drop, so redraws wait until the pointer is released.
	 */
	private dragHeld = false;
	private redrawAfterDrag = false;

	constructor(app: App, plugin: MarkrPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		this.editor = new MarkerEditor(app, plugin, () =>
			this.redisplayPreservingScroll(),
		);
		// Scope for styles.css. containerEl is a generic .vertical-tab-content,
		// and an id outranks theme rules for .setting-item built from classes.
		this.containerEl.id = "markr-settings";
		// Leaving the autocomplete key field while it's invalid puts back the
		// saved key; the invalid text was never saved. Checks the value itself,
		// not the framework's is-invalid class, which can land after a quick
		// blur. The input event makes the framework re-validate and clear the error.
		this.containerEl.addEventListener("focusout", (evt) => {
			const input = evt.target;
			if (!(input instanceof HTMLInputElement)) return;
			if (!input.closest(`.${KEY_ROW_CLS}`)) return;
			if (autocompleteKeyError(input.value) === null) return;
			input.value = this.plugin.settings.behavior.autocompleteKey;
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
		this.containerEl.addEventListener(
			"pointerdown",
			(evt) => {
				const target = evt.targetNode;
				if (target?.instanceOf(Element) && target.closest(".mod-drag-handle")) {
					this.dragHeld = true;
				}
			},
			true,
		);
		// Capture on the window runs before Obsidian's own pointerup handling,
		// which calls onReorder when the row moved.
		plugin.registerDomEvent(window, "pointerup", () => this.releaseDrag(), true);
		plugin.registerDomEvent(window, "pointercancel", () => this.releaseDrag(), true);
		// Rows edit the colors of the current mode, so a theme switch while
		// the tab is open has to redraw them. css-change also fires for snippet
		// toggles; those leave the mode alone and skip the redraw.
		let shownMode = editMode();
		plugin.registerEvent(
			app.workspace.on("css-change", () => {
				const mode = editMode();
				if (mode === shownMode) return;
				shownMode = mode;
				if (!this.containerEl.isShown()) return;
				this.blurFocusedControl();
				this.redisplayPreservingScroll();
			}),
		);
	}

	override hide(): void {
		this.editor.discardUnsavedDrafts();
		this.editor.closeCreator();
	}

	/** Opens this tab with the marker group scrolled to the top. */
	openAtMarkers(): void {
		if (!openSettingsTab(this.app, this.plugin.manifest.id)) {
			new Notice("Open the plugin settings to edit markers.");
			return;
		}
		window.requestAnimationFrame(() => {
			const group = this.containerEl.querySelector(`.${MARKERS_GROUP_CLS}`);
			const scroller = this.getScrollContainer();
			if (!group || !scroller) return;
			// Line the group up where content starts at scrollTop 0. On phones
			// that top padding clears Obsidian's floating header, which
			// scrollIntoView would tuck the heading under.
			const contentTop =
				scroller.getBoundingClientRect().top +
				parseFloat(getComputedStyle(scroller).paddingTop);
			scroller.scrollTop += group.getBoundingClientRect().top - contentTop;
		});
	}

	// Bridge for declarative `control` definitions: PluginSettings is nested +
	// readonly, so the framework's default `plugin.settings[key]` binding can't
	// read/write it directly. Dot-path keys route through updateSettings instead.
	override getControlValue(key: string): unknown {
		switch (key) {
			case "priority.enabled":
				return this.plugin.settings.priority.enabled;
			case "behavior.hideMarkerWhenCursorAway":
				return this.plugin.settings.behavior.hideMarkerWhenCursorAway;
			case "behavior.showTooltips":
				return this.plugin.settings.behavior.showTooltips;
			case "behavior.autoBandTint":
				return this.plugin.settings.behavior.autoBandTint;
			case "behavior.autocomplete":
				return this.plugin.settings.behavior.autocomplete;
			case "behavior.autocompleteKey":
				return this.plugin.settings.behavior.autocompleteKey;
			case "performance.applyInReadingView":
				return this.plugin.settings.performance.applyInReadingView;
			default:
				return undefined;
		}
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		switch (key) {
			case "priority.enabled":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					priority: { enabled: value as boolean },
				}));
				// Adds or removes the built-in rows (priorityItems).
				this.redisplayPreservingScroll();
				return;
			case "behavior.hideMarkerWhenCursorAway":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					behavior: {
						...settings.behavior,
						hideMarkerWhenCursorAway: value as boolean,
					},
				}));
				return;
			case "behavior.showTooltips":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					behavior: { ...settings.behavior, showTooltips: value as boolean },
				}));
				return;
			case "behavior.autoBandTint":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					behavior: { ...settings.behavior, autoBandTint: value as boolean },
				}));
				return;
			case "behavior.autocomplete":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					behavior: { ...settings.behavior, autocomplete: value as boolean },
				}));
				// Re-checks the key row's `disabled` in place. A full update()
				// re-renders every marker row (about 50 ms with 150 markers).
				this.refreshDomState();
				return;
			case "behavior.autocompleteKey":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					behavior: { ...settings.behavior, autocompleteKey: value as string },
				}));
				return;
			case "performance.applyInReadingView":
				await this.plugin.updateSettings((settings: PluginSettings) => ({
					...settings,
					performance: {
						...settings.performance,
						applyInReadingView: value as boolean,
					},
				}));
				return;
		}
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		this.editor.reset();
		return [
			{
				type: "group",
				heading: "Defaults",
				items: [
					{
						name: "Enable priority markers",
						desc: "Enables the built-in priority triggers: !, !!, !!!",
						control: { type: "toggle", key: "priority.enabled" },
					},
					{
						name: "Automatic background tint",
						desc: "Tints each marker's background with its icon color, unless it sets its own.",
						control: { type: "toggle", key: "behavior.autoBandTint" },
					},
					{
						name: "Apply in reading view",
						desc: "May impact performance. Switch views to apply.",
						control: {
							type: "toggle",
							key: "performance.applyInReadingView",
						},
					},
				],
			},
			{
				type: "group",
				heading: "Editor",
				items: [
					{
						name: "Reveal trigger at cursor",
						desc: "Show the raw trigger when the cursor is next to it.",
						control: {
							type: "toggle",
							key: "behavior.hideMarkerWhenCursorAway",
						},
					},
					{
						name: "Show tooltips on markers",
						desc: "Show the marker label when hovering a rendered marker badge.",
						control: { type: "toggle", key: "behavior.showTooltips" },
					},
					{
						name: "Autocomplete while typing",
						desc: "Type the key after a list bullet to choose a marker by name.",
						control: { type: "toggle", key: "behavior.autocomplete" },
					},
					{
						name: "Autocomplete key",
						// Items take no class; showKeyError() tags the row through this
						// span, since validate runs on every mount.
						desc: createFragment((f) => {
							f.createSpan({
								cls: KEY_DESC_CLS,
								text: AUTOCOMPLETE_KEY_DESC,
								attr: { "aria-live": "polite" },
							});
						}),
						control: {
							type: "text",
							key: "behavior.autocompleteKey",
							disabled: () => !this.plugin.settings.behavior.autocomplete,
							placeholder: ";",
							validate: (value: string) => {
								const error = autocompleteKeyError(value);
								this.showKeyError(error);
								return error ?? undefined;
							},
						},
					},
				],
			},
			{
				type: "group",
				heading: "Personalize Markers",
				cls: MARKERS_GROUP_CLS,
				extraButtons: [
					(button: ExtraButtonComponent) => {
						button.setIcon("plus").setTooltip("Add custom marker");
						button.onClick(() => this.editor.openCreator());
					},
				],
				items: this.priorityItems(),
			},
			...this.customMarkerGroups(),
		];
	}

	/**
	 * Left out while priority markers are off, not hidden with `visible`:
	 * Obsidian hides a group whose rows are all hidden, heading and "+" too.
	 */
	private priorityItems(): SettingGroupItem[] {
		if (!this.plugin.settings.priority.enabled) return [];
		return priorityMarkers(this.plugin.settings.markers).map((marker) => ({
			name: marker.label,
			searchable: false,
			render: (setting: Setting) => {
				this.editor.configurePrioritySetting(setting, marker);
			},
		}));
	}

	/**
	 * Custom rows go in a list of their own, below the built-in rows. A list
	 * puts a drag handle on every row, so the built-in rows and the creator
	 * stay out of it. Its drag counts only shown rows while Alt+arrow counts
	 * hidden ones too, so no row in it may be hidden with `visible`.
	 */
	private customMarkerGroups(): SettingDefinitionItem[] {
		const markers = customMarkers(this.plugin.settings.markers);
		// The order the list shows, which onReorder's indices refer to.
		const shownIds = markers.map((m) => m.id);
		const groups: SettingDefinitionItem[] = [];

		// Also while empty, so the creator group after it keeps its place in
		// the list of groups. Obsidian keys groups without a heading by
		// position, and a new key rebuilds the creator row mid-edit.
		groups.push({
			type: "list",
			cls: `${MARKERS_CONTINUED_CLS} ${MARKERS_LIST_CLS}`,
			visible: markers.length > 0,
			onReorder: (from: number, to: number) => this.onReorder(shownIds, from, to),
			items: markers.map((marker) => ({
				// Obsidian keys rows by name, and labels saved before they had
				// to differ can repeat. The row clears its name, so it never shows.
				name: marker.id,
				searchable: false,
				render: (setting: Setting) => {
					this.editor.configureCustomSetting(setting, marker);
				},
			})),
		});

		if (this.editor.isCreatorOpen) {
			groups.push({
				type: "group",
				cls: MARKERS_CONTINUED_CLS,
				items: [
					{
						name: "New marker",
						searchable: false,
						render: (setting: Setting) => {
							this.editor.configureCreatorSetting(setting);
						},
					},
				],
			});
		}

		return groups;
	}

	private onReorder(shownIds: readonly string[], from: number, to: number): void {
		const focusedId = this.containerEl.doc.activeElement
			?.closest(`[${MARKER_ID_ATTR}]`)
			?.getAttribute(MARKER_ID_ATTR);
		this.blurFocusedControl();
		const saved = this.editor.reorderCustom(shownIds, from, to);
		// Right away, and without putting the scroll back: Obsidian then
		// focuses the row at `to` and scrolls it into view. A drag has already
		// moved the row, so when nothing was saved this puts it back.
		this.redrawAfterDrag = false;
		this.update();
		// Obsidian's focus went to whatever row now sits at `to`.
		if (!saved && focusedId) {
			window.setTimeout(() => this.focusMarkerRow(focusedId));
		}
	}

	private focusMarkerRow(markerId: string): void {
		const row = this.containerEl.querySelector<HTMLElement>(
			`[${MARKER_ID_ATTR}="${CSS.escape(markerId)}"]`,
		);
		if (!row) return;
		row.focus({ preventScroll: true });
		row.scrollIntoView({ block: "nearest" });
	}

	/** Runs the redraw a drag held back, after Obsidian handled the drop. */
	private releaseDrag(): void {
		if (!this.dragHeld) return;
		this.dragHeld = false;
		if (!this.redrawAfterDrag) return;
		window.setTimeout(() => {
			if (!this.redrawAfterDrag) return;
			this.redrawAfterDrag = false;
			this.redisplayPreservingScroll();
		});
	}

	/**
	 * Blurs the focused field in this tab, so a half-typed edit saves through
	 * its row's onBlur. The save updates settings synchronously, before a
	 * redraw or a reorder reads them.
	 */
	private blurFocusedControl(): void {
		const focused = this.containerEl.doc.activeElement;
		if (focused?.instanceOf(HTMLElement) && this.containerEl.contains(focused)) {
			focused.blur();
		}
	}

	/**
	 * Shows the autocomplete key's validation error in its description, which
	 * keeps the row's height (styles.css hides Obsidian's error line), and tags
	 * the row for styles.css. Looked up on the page: the rendered description
	 * is a copy of the definition's.
	 */
	private showKeyError(error: string | null): void {
		const desc = this.containerEl.querySelector<HTMLElement>(`.${KEY_DESC_CLS}`);
		if (!desc) return;
		desc.closest(".setting-item")?.addClass(KEY_ROW_CLS);
		desc.setText(error ?? AUTOCOMPLETE_KEY_DESC);
		desc.toggleClass("mr-setting-error", error !== null);
	}

	private getScrollContainer(): Element | null {
		return this.containerEl.closest(".vertical-tab-content");
	}

	private redisplayPreservingScroll(): void {
		if (this.dragHeld) {
			this.redrawAfterDrag = true;
			return;
		}
		const restoreScrollTop = this.getScrollContainer()?.scrollTop ?? null;
		this.update();
		if (restoreScrollTop !== null) {
			window.requestAnimationFrame(() => {
				const scroller = this.getScrollContainer();
				if (scroller) scroller.scrollTop = restoreScrollTop;
			});
		}
	}
}
