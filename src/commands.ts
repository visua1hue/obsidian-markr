import { type Editor, Plugin } from "obsidian";
import { priorityMarkers, type MarkerDef, type PluginSettings } from "./settings/types";
import { parseLine, rewriteTriggerRegion } from "./editor/lineEdit";
import { matcherFor } from "./editor/matcher";

function applyMarker(
	editor: Editor,
	def: MarkerDef,
	getSettings: () => PluginSettings,
): void {
	const lineNum = editor.getCursor().line;
	const text = editor.getLine(lineNum);
	const parts = parseLine(text, matcherFor(getSettings()));
	if (!parts) return;
	rewriteTriggerRegion(
		editor,
		lineNum,
		parts.prefix,
		parts.existing?.chunk ?? "",
		`${def.trigger} `,
	);
}

function removeMarker(editor: Editor, getSettings: () => PluginSettings): void {
	const lineNum = editor.getCursor().line;
	const text = editor.getLine(lineNum);
	const parts = parseLine(text, matcherFor(getSettings()));
	if (!parts || !parts.existing) return;
	rewriteTriggerRegion(editor, lineNum, parts.prefix, parts.existing.chunk, "");
}

function cyclePriority(
	editor: Editor,
	dir: 1 | -1,
	getSettings: () => PluginSettings,
): void {
	const settings = getSettings();
	if (!settings.priority.enabled) return;
	const lineNum = editor.getCursor().line;
	const text = editor.getLine(lineNum);
	const parts = parseLine(text, matcherFor(settings));
	if (!parts) return;

	const current =
		parts.existing && parts.existing.def.kind === "priority"
			? parts.existing.def.trigger
			: "";
	// No marker, then each level from lowest to highest, then back to none.
	const cycle: string[] = ["", ...priorityMarkers(settings.markers).map((m) => m.trigger)];
	const idx = cycle.indexOf(current);
	const baseIdx = idx === -1 ? 0 : idx;
	const nextTrigger = cycle[(baseIdx + dir + cycle.length) % cycle.length]!;

	const newChunk = nextTrigger === "" ? "" : `${nextTrigger} `;
	rewriteTriggerRegion(editor, lineNum, parts.prefix, parts.existing?.chunk ?? "", newChunk);
}

/** Command id (without the plugin prefix) for a custom marker. */
export function customCommandId(markerId: string): string {
	return `apply-custom-${markerId}`;
}

/**
 * `registered` maps each registered command id to the label in its name.
 * Every addCommand leaves a cleanup entry on the plugin until unload, so only
 * markers that were added, removed, or renamed touch the command list.
 */
export function syncCustomMarkerCommands(
	plugin: Plugin,
	getSettings: () => PluginSettings,
	registered: Map<string, string>,
): void {
	const wanted = new Map<string, MarkerDef>();
	for (const marker of getSettings().markers) {
		if (marker.kind === "custom") {
			wanted.set(customCommandId(marker.id), marker);
		}
	}

	for (const [id, label] of registered) {
		if (wanted.get(id)?.label === label) continue;
		plugin.removeCommand(id);
		registered.delete(id);
	}

	for (const [id, marker] of wanted) {
		if (registered.has(id)) continue;
		const markerId = marker.id;
		plugin.addCommand({
			id,
			name: `Apply "${marker.label}" marker`,
			editorCallback: (editor) => {
				// Look up at call time: a trigger edit keeps the command.
				const current = getSettings().markers.find((m) => m.id === markerId);
				if (current) applyMarker(editor, current, getSettings);
			},
		});
		registered.set(id, marker.label);
	}
}

export function registerCommands(
	plugin: Plugin,
	getSettings: () => PluginSettings,
): void {
	for (const def of priorityMarkers(getSettings().markers)) {
		plugin.addCommand({
			id: `apply-${def.id}`,
			name: `Apply "${def.label}" marker`,
			editorCallback: (editor) => {
				if (!getSettings().priority.enabled) return;
				applyMarker(editor, def, getSettings);
			},
		});
	}

	plugin.addCommand({
		id: "cycle-priority",
		name: "Cycle priority",
		editorCallback: (editor) => cyclePriority(editor, 1, getSettings),
	});

	plugin.addCommand({
		id: "remove",
		name: "Remove marker from line",
		editorCallback: (editor) => removeMarker(editor, getSettings),
	});
}
