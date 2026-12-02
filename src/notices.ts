import { Notice } from "obsidian";

/**
 * Every notice Markr shows, kept together so the wording matches: sentence
 * case, no final period. notify() puts "Markr: " in front.
 */
export const NOTICES = {
	triggerRequired: "Trigger is required",
	triggerTooLong: (trigger: string) => `Trigger "${trigger}" is too long`,
	triggerSpaces: (trigger: string) => `Trigger "${trigger}" can't contain spaces`,
	triggerInUse: (trigger: string, usedBy: string) =>
		`Trigger "${trigger}" is already in use by "${usedBy}"`,
	labelRequired: "Label is required",
	labelInUse: (label: string) => `Label "${label}" is already in use`,
	labelReserved: (label: string) => `Label "${label}" is reserved for a built-in marker`,
	keyEmpty: "Autocomplete key requires at least one character",
	keySpace: "Autocomplete key can't be a space",
	keyTooLong: "Autocomplete key must be one character",
	openSettings: "Open the plugin settings to edit markers",
	openHotkeys: "Open the hotkey settings to assign one",
} as const;

/** Notices shown by notify(), by message, until they leave the screen. */
const shown = new Map<string, Notice>();

/**
 * Shows `message` as a notice, prefixed with "Markr: " since a notice shows
 * apart from what caused it. Skipped while the same message is still on
 * screen: leaving a field twice with the same mistake shows it once.
 */
export function notify(message: string): void {
	for (const [text, notice] of shown) {
		if (!notice.messageEl.isConnected) shown.delete(text);
	}
	if (shown.has(message)) return;
	shown.set(message, new Notice(`Markr: ${message}`));
}
