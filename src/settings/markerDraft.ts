import { Notice } from "obsidian";

import type { ThemeMode } from "../theme/autoBand";
import {
	makeTrigger,
	type ColorPair,
	type MarkerColor,
	type MarkerDef,
	type Trigger,
} from "./types";

/**
 * A row's editable values. The colors belong to `mode`, the mode Obsidian is in
 * while settings render: in light mode the marker's light colors, in dark mode
 * only its dark picks. `inherited` holds what an unset dark slot falls back to
 * (the light colors); it is empty in light mode.
 */
export interface CustomMarkerDraft {
	trigger: string;
	label: string;
	icon: string;
	/**
	 * The saved icon this row last showed. While `icon` still equals it, the
	 * row hasn't picked another, so a save keeps whatever is saved by then,
	 * such as a vault icon's new path after its file was renamed.
	 */
	savedIcon: string;
	mode: ThemeMode;
	/** Undefined means inherited, else automatic. */
	bg?: string;
	/** Undefined means inherited, else the theme's text color. */
	fg?: string;
	badgeBg?: string;
	inherited: { bg?: string; fg?: string; badgeBg?: string };
	/**
	 * The field the last save attempt rejected, shown with a red border until
	 * the field is edited. An empty field shows it only while not focused.
	 */
	invalidTrigger?: boolean;
	invalidLabel?: boolean;
}

export const DEFAULT_DRAFT: CustomMarkerDraft = {
	trigger: "",
	label: "",
	icon: "",
	savedIcon: "",
	mode: "light",
	// No fg: a new marker's icon follows the theme's text color until one is picked.
	inherited: {},
};

/**
 * The mode whose colors settings edit: the one Obsidian is in. Every window
 * carries the same theme class, so any focused one gives the answer.
 */
export function editMode(): ThemeMode {
	return activeDocument.body.hasClass("theme-dark") ? "dark" : "light";
}

/** A marker's light colors, the base every mode falls back to. */
function lightPair(color: MarkerColor): ColorPair {
	return color.kind === "single" ? color.value : color.light;
}

/** A color pair without bg/fg keys for unset colors, rather than undefined values. */
function definedPair(bg: string | undefined, fg: string | undefined): ColorPair {
	const pair: { bg?: string; fg?: string } = {};
	if (bg !== undefined) pair.bg = bg;
	if (fg !== undefined) pair.fg = fg;
	return pair;
}

/**
 * The draft's trigger, label and icon ready to save, or null after a notice,
 * with the rejected field flagged on the draft.
 */
export function parseDraft(
	draft: CustomMarkerDraft,
): { trigger: Trigger; label: string; icon: string | null } | null {
	const triggerText = draft.trigger.trim();
	const label = draft.label.trim();
	const icon = draft.icon.trim();

	let trigger: Trigger;
	try {
		trigger = makeTrigger(triggerText);
	} catch (e) {
		new Notice(e instanceof Error ? e.message : "Invalid trigger.");
		draft.invalidTrigger = true;
		return null;
	}

	if (!label) {
		new Notice("Label is required.");
		draft.invalidLabel = true;
		return null;
	}

	return { trigger, label, icon: icon.length > 0 ? icon : null };
}

export function draftFromMarker(
	marker: Extract<MarkerDef, { kind: "custom" }>,
	mode: ThemeMode,
): CustomMarkerDraft {
	const light = lightPair(marker.color);
	const base = {
		trigger: marker.trigger,
		label: marker.label,
		icon: marker.icon ?? "",
		savedIcon: marker.icon ?? "",
		mode,
	};
	if (mode === "light") {
		return { ...base, bg: light.bg, fg: light.fg, badgeBg: marker.badgeBg, inherited: {} };
	}
	const dark = marker.color.kind === "split" ? marker.color.dark : {};
	return {
		...base,
		bg: dark.bg,
		fg: dark.fg,
		badgeBg: marker.badgeBgDark,
		inherited: { bg: light.bg, fg: light.fg, badgeBg: marker.badgeBg },
	};
}

/** Display only (priority rows are read-only): the colors in use in `mode`. */
export function draftFromPriority(
	marker: Extract<MarkerDef, { kind: "priority" }>,
	mode: ThemeMode,
): CustomMarkerDraft {
	const light = lightPair(marker.color);
	const colors =
		mode === "dark" && marker.color.kind === "split"
			? { bg: marker.color.dark.bg ?? light.bg, fg: marker.color.dark.fg ?? light.fg }
			: light;
	return {
		trigger: marker.trigger,
		label: marker.label,
		icon: "",
		savedIcon: "",
		mode,
		bg: colors.bg,
		fg: colors.fg,
		badgeBg: (mode === "dark" ? marker.badgeBgDark : undefined) ?? marker.badgeBg ?? colors.bg,
		inherited: {},
	};
}

/**
 * The marker color after an edit in `draft.mode`. The other mode's colors are
 * kept from `original`. Dark picks are stored as a split color; once none are
 * left the color goes back to single, so markers never edited in dark mode
 * keep their original shape.
 */
export function colorFromDraft(
	draft: CustomMarkerDraft,
	original?: MarkerColor,
): MarkerColor {
	const edited = definedPair(draft.bg, draft.fg);
	const light = draft.mode === "light" ? edited : original ? lightPair(original) : {};
	const dark =
		draft.mode === "dark" ? edited : original?.kind === "split" ? original.dark : {};
	if (dark.bg === undefined && dark.fg === undefined) {
		return { kind: "single", value: light };
	}
	return { kind: "split", light, dark };
}

/** The badge field `draft.mode` edits. The other mode's is left as saved. */
export function badgeFromDraft(
	draft: CustomMarkerDraft,
): { badgeBg?: string } | { badgeBgDark?: string } {
	return draft.mode === "dark" ? { badgeBgDark: draft.badgeBg } : { badgeBg: draft.badgeBg };
}

export function isDraftEqual(a: CustomMarkerDraft, b: CustomMarkerDraft): boolean {
	return (
		a.trigger === b.trigger &&
		a.label === b.label &&
		a.icon === b.icon &&
		a.bg === b.bg &&
		a.fg === b.fg &&
		a.badgeBg === b.badgeBg
	);
}
