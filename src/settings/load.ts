import { DEFAULT_SETTINGS, priorityMarkers, type MarkerDef, type PluginSettings } from "./types";

// Priority markers aren't user-editable, so a saved copy is never user
// intent -- always resync from defaults so fixes reach existing vaults.
function withCurrentPriorityDefaults(markers: readonly MarkerDef[]): MarkerDef[] {
	const defaults = new Map(priorityMarkers(DEFAULT_SETTINGS.markers).map((m) => [m.id, m]));
	return markers.map((m) => (m.kind === "priority" ? (defaults.get(m.id) ?? m) : m));
}

/**
 * Settings from what loadData() returned: the defaults, with each saved
 * value on top. Keys added since the data was saved get their defaults.
 */
export function loadSettings(saved: unknown): PluginSettings {
	if (!saved) return DEFAULT_SETTINGS;
	// data.json is only ever written by saveData(this.settings).
	const loaded = saved as Partial<PluginSettings>;
	return {
		...DEFAULT_SETTINGS,
		...loaded,
		markers: withCurrentPriorityDefaults(loaded.markers ?? DEFAULT_SETTINGS.markers),
		priority: { ...DEFAULT_SETTINGS.priority, ...(loaded.priority ?? {}) },
		behavior: { ...DEFAULT_SETTINGS.behavior, ...(loaded.behavior ?? {}) },
		performance: { ...DEFAULT_SETTINGS.performance, ...(loaded.performance ?? {}) },
	};
}
