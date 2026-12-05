import { NOTICES } from "../notices";

export type Trigger = string & { readonly __brand: "Trigger" };

/** Counted in UTF-16 code units, the same unit `maxlength` uses. */
export const MAX_TRIGGER_LENGTH = 32;

export function makeTrigger(s: string): Trigger {
	if (s.length < 1) throw new Error(NOTICES.triggerRequired);
	if (s.length > MAX_TRIGGER_LENGTH) throw new Error(NOTICES.triggerTooLong(s));
	if (/\s/.test(s)) throw new Error(NOTICES.triggerSpaces(s));
	return s as Trigger;
}

/** Why an autocomplete key can't be used, as its notice, or null when it can. */
export function autocompleteKeyError(s: string): string | null {
	if (s.length === 0) return NOTICES.keyEmpty;
	if (/\s/.test(s)) return NOTICES.keySpace;
	// Code points, so a single emoji (two UTF-16 units) still counts as one.
	if (Array.from(s).length > 1) return NOTICES.keyTooLong;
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

export type PriorityMarker = Extract<MarkerDef, { kind: "priority" }>;
export type CustomMarker = Extract<MarkerDef, { kind: "custom" }>;
export type PriorityId = PriorityMarker["id"];

const PRIORITY_RANK: Record<PriorityId, number> = { p1: 1, p2: 2, p3: 3 };

/** Built-in markers, lowest level first, wherever they sit in `markers`. */
export function priorityMarkers(markers: readonly MarkerDef[]): PriorityMarker[] {
	return markers
		.filter((m): m is PriorityMarker => m.kind === "priority")
		.sort((a, b) => PRIORITY_RANK[a.id] - PRIORITY_RANK[b.id]);
}

/** Custom markers in their saved order. */
export function customMarkers(markers: readonly MarkerDef[]): CustomMarker[] {
	return markers.filter((m): m is CustomMarker => m.kind === "custom");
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
