// The settings tab's toggle and text controls, by the dot-path key their
// definitions use. PluginSettings is nested and readonly, so the framework's
// default `plugin.settings[key]` binding can't read or write it.

import type { PluginSettings } from "./types";

interface Control {
	get(settings: PluginSettings): unknown;
	/** The settings with this control's value replaced by `value`. */
	set(settings: PluginSettings, value: unknown): PluginSettings;
}

type Behavior = PluginSettings["behavior"];

const toBool = (value: unknown): boolean => value === true;
const toText = (value: unknown): string => (typeof value === "string" ? value : String(value));

function behavior<K extends keyof Behavior>(key: K, parse: (value: unknown) => Behavior[K]): Control {
	return {
		get: (s) => s.behavior[key],
		set: (s, value) => ({ ...s, behavior: { ...s.behavior, [key]: parse(value) } }),
	};
}

export const CONTROLS: ReadonlyMap<string, Control> = new Map<string, Control>([
	[
		"priority.enabled",
		{
			get: (s) => s.priority.enabled,
			set: (s, value) => ({ ...s, priority: { ...s.priority, enabled: toBool(value) } }),
		},
	],
	["behavior.hideMarkerWhenCursorAway", behavior("hideMarkerWhenCursorAway", toBool)],
	["behavior.showTooltips", behavior("showTooltips", toBool)],
	["behavior.autoBandTint", behavior("autoBandTint", toBool)],
	["behavior.autocomplete", behavior("autocomplete", toBool)],
	["behavior.autocompleteKey", behavior("autocompleteKey", toText)],
	[
		"performance.applyInReadingView",
		{
			get: (s) => s.performance.applyInReadingView,
			set: (s, value) => ({
				...s,
				performance: { ...s.performance, applyInReadingView: toBool(value) },
			}),
		},
	],
]);
