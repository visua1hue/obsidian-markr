import { Plugin } from "obsidian";
import { DEFAULT_SETTINGS, type MarkerDef, type PluginSettings } from "./settings/types";
import { MarkrSettingTab } from "./settings";
import { buildMarkrExtension } from "./editor/viewPlugin";
import { buildPostProcessor } from "./reading/postProcessor";
import { registerCommands, syncCustomMarkerCommands } from "./commands";
import { registerVaultIconEvents } from "./icons/vaultEvents";
import { MarkerSuggest } from "./editor/markerSuggest";

// Priority markers aren't user-editable, so a saved copy is never user
// intent -- always resync from defaults so fixes reach existing vaults.
function withCurrentPriorityDefaults(markers: readonly MarkerDef[]): MarkerDef[] {
	const defaults = new Map(
		DEFAULT_SETTINGS.markers
			.filter((m): m is Extract<MarkerDef, { kind: "priority" }> => m.kind === "priority")
			.map((m) => [m.id, m]),
	);
	return markers.map((m) => (m.kind === "priority" ? (defaults.get(m.id) ?? m) : m));
}

export default class MarkrPlugin extends Plugin {
	settings: PluginSettings = DEFAULT_SETTINGS;
	private readonly customCommands = new Map<string, string>();

	async onload(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<PluginSettings> | null;
		this.settings = loaded
			? {
					...DEFAULT_SETTINGS,
					...loaded,
					markers: withCurrentPriorityDefaults(loaded.markers ?? DEFAULT_SETTINGS.markers),
					priority: { ...DEFAULT_SETTINGS.priority, ...(loaded.priority ?? {}) },
					behavior: { ...DEFAULT_SETTINGS.behavior, ...(loaded.behavior ?? {}) },
					performance: { ...DEFAULT_SETTINGS.performance, ...(loaded.performance ?? {}) },
				}
			: DEFAULT_SETTINGS;

		// styles.css gates on body[data-markr] -- every window needs it, not
		// just the main one onload alone would reach.
		const mark = (body: HTMLElement) => this.markBody(body);
		this.forEachBody(mark);
		this.app.workspace.onLayoutReady(() => this.forEachBody(mark));
		this.registerEvent(
			this.app.workspace.on("window-open", (_, win) => {
				this.markBody(win.document.body);
			}),
		);

		// Before the editor extension, so badges can read vault icons on first draw.
		registerVaultIconEvents(this);

		this.registerEditorExtension(buildMarkrExtension(() => this.settings));
		this.registerEditorSuggest(new MarkerSuggest(this.app, () => this.settings));
		this.registerMarkdownPostProcessor(
			buildPostProcessor(() => this.settings),
		);
		const settingTab = new MarkrSettingTab(this.app, this);
		this.addSettingTab(settingTab);

		registerCommands(this, () => this.settings);
		this.addCommand({
			id: "open-settings",
			name: "Open settings",
			callback: () => settingTab.openAtMarkers(),
		});
		syncCustomMarkerCommands(this, () => this.settings, this.customCommands);
	}

	onunload(): void {
		const unmark = (body: HTMLElement) => {
			delete body.dataset.markr;
			body.removeClass("mr-auto-tint-off");
		};
		this.forEachBody(unmark);
	}

	/** The main window's body, then the body of every window with a leaf. */
	private forEachBody(fn: (body: HTMLElement) => void): void {
		// The workspace root always lives in the main window. activeDocument
		// would be a popout's while one has focus.
		fn(this.app.workspace.containerEl.doc.body);
		this.app.workspace.iterateAllLeaves((leaf) => fn(leaf.view.containerEl.doc.body));
	}

	/** Body-level flags styles.css reads: data-markr, and the auto tint switch. */
	private markBody(body: HTMLElement): void {
		body.dataset.markr = "";
		body.toggleClass("mr-auto-tint-off", !this.settings.behavior.autoBandTint);
	}

	async updateSettings(
		updater: (s: PluginSettings) => PluginSettings,
	): Promise<void> {
		this.settings = updater(this.settings);
		await this.saveData(this.settings);
		this.forEachBody((body) => this.markBody(body));
		this.app.workspace.updateOptions();
		syncCustomMarkerCommands(this, () => this.settings, this.customCommands);
	}

	async resetSettings(): Promise<void> {
		await this.updateSettings(() => DEFAULT_SETTINGS);
	}
}
