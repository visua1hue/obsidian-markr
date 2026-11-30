export type Trigger = string & { readonly __brand: "Trigger" };

/** Counted in UTF-16 code units, the same unit `maxlength` uses. */
export const MAX_TRIGGER_LENGTH = 32;

export function makeTrigger(s: string): Trigger {
	if (s.length < 1 || s.length > MAX_TRIGGER_LENGTH)
		throw new Error(
			`Trigger must be 1 to ${MAX_TRIGGER_LENGTH} characters: "${s}"`,
		);
	if (/\s/.test(s))
		throw new Error(`Trigger may not contain whitespace: "${s}"`);
	return s as Trigger;
}

/** Why an autocomplete key can't be used, or null when it can. */
export function autocompleteKeyError(s: string): string | null {
	if (s.length === 0) return "Requires at least one character.";
	if (/\s/.test(s)) return "Spaces aren't allowed.";
	// Code points, so a single emoji (two UTF-16 units) still counts as one.
	if (Array.from(s).length > 1) return "Only one character is allowed.";
	return null;
}

export interface ColorPair {
	/** Band color. Absent means automatic: a pastel of `fg` (theme/autoBand.ts). */
	readonly bg?: string;
	/** Icon color. Absent means the theme's text color (--text-normal), live. */
	readonly fg?: string;
}

export type MarkerColor =
	| { kind: "single"; value: ColorPair }
	/** Dark slots left unset fall back to the light ones (theme/cssVars.ts). */
	| { kind: "split"; light: ColorPair; dark: ColorPair };

export type MarkerDef =
	| {
			readonly kind: "priority";
			readonly id: "p1" | "p2" | "p3";
			readonly trigger: Trigger;
			readonly label: string;
			readonly color: MarkerColor;
			readonly icon: string | null;
			readonly badgeBg?: string;
			/** Badge color in dark mode. Absent means badgeBg is used. */
			readonly badgeBgDark?: string;
	  }
	| {
			readonly kind: "custom";
			readonly id: string;
			readonly trigger: Trigger;
			readonly label: string;
			readonly color: MarkerColor;
			readonly icon: string | null;
			readonly badgeBg?: string;
			/** Badge color in dark mode. Absent means badgeBg is used. */
			readonly badgeBgDark?: string;
	  };

export interface PluginSettings {
	readonly markers: readonly MarkerDef[];
	readonly priority: { readonly enabled: boolean };
	readonly performance: {
		readonly applyInReadingView: boolean;
	};
	readonly behavior: {
		readonly hideMarkerWhenCursorAway: boolean;
		readonly showTooltips: boolean;
		/** Markers without a band color get a pastel of their icon color; off, neutral grey. */
		readonly autoBandTint: boolean;
		/** Typing `autocompleteKey` right after a list bullet lists markers. */
		readonly autocomplete: boolean;
		readonly autocompleteKey: string;
	};
}

export const DEFAULT_SETTINGS: PluginSettings = {
	markers: [
		{
			kind: "priority",
			id: "p3",
			trigger: makeTrigger("!!!"),
			label: "Critical",
			color: {
				kind: "split",
				light: { bg: "#FFC4CA", fg: "#7A1F25" },
				dark: { bg: "#A8434F", fg: "#FFC4CA" },
			},
			icon: null,
		},
		{
			kind: "priority",
			id: "p2",
			trigger: makeTrigger("!!"),
			label: "Urgent",
			color: {
				kind: "split",
				light: { bg: "#FFC4CA", fg: "#7A1F25" },
				dark: { bg: "#A8434F", fg: "#FFC4CA" },
			},
			icon: null,
		},
		{
			kind: "priority",
			id: "p1",
			trigger: makeTrigger("!"),
			label: "Important",
			color: {
				kind: "split",
				light: { bg: "#FFC4CA", fg: "#7A1F25" },
				dark: { bg: "#A8434F", fg: "#FFC4CA" },
			},
			icon: null,
		},
	],
	priority: { enabled: true },
	performance: { applyInReadingView: true },
	behavior: {
		hideMarkerWhenCursorAway: true,
		showTooltips: false,
		autoBandTint: true,
		autocomplete: false,
		autocompleteKey: ";",
	},
};
