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
import { MarkerEditor, customMarkers, priorityMarkers } from "./markerEditor";
import { openSettingsTab } from "./internals";
import { autocompleteKeyError, type PluginSettings } from "./types";

const MARKERS_GROUP_CLS = "mr-markers-group";
/** On the Autocomplete key row: no divider above it, a one-character field. */
const KEY_ROW_CLS = "mr-setting-joined";
/** The key row's description, which shows its validation error in place. */
const KEY_DESC_CLS = "mr-autocomplete-key-desc";
const AUTOCOMPLETE_KEY_DESC = "Keep typing to filter. Default ;";

export class MarkrSettingTab extends PluginSettingTab {
	plugin: MarkrPlugin;
	private readonly editor: MarkerEditor;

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
				// Blur first so a half-typed edit saves through its row's onBlur;
				// the save updates settings synchronously, before the redraw reads them.
				const focused = this.containerEl.doc.activeElement;
				if (focused?.instanceOf(HTMLElement) && this.containerEl.contains(focused)) {
					focused.blur();
				}
				this.redisplayPreservingScroll();
			}),
		);
	}

	override hide(): void {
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
				items: this.markerItems(),
			},
		];
	}

	private markerItems(): SettingGroupItem[] {
		const items: SettingGroupItem[] = [];

		for (const marker of priorityMarkers(this.plugin.settings.markers)) {
			items.push({
				name: marker.label,
				searchable: false,
				visible: () => this.plugin.settings.priority.enabled,
				render: (setting: Setting) => {
					this.editor.configurePrioritySetting(setting, marker);
				},
			});
		}

		for (const marker of customMarkers(this.plugin.settings.markers)) {
			items.push({
				name: marker.label,
				searchable: false,
				render: (setting: Setting) => {
					this.editor.configureCustomSetting(setting, marker);
				},
			});
		}

		if (this.editor.isCreatorOpen) {
			items.push({
				name: "New marker",
				searchable: false,
				render: (setting: Setting) => {
					this.editor.configureCreatorSetting(setting);
				},
			});
		}

		return items;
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
