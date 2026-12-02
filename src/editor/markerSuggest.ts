import {
	type App,
	type Editor,
	type EditorPosition,
	EditorSuggest,
	type EditorSuggestContext,
	type EditorSuggestTriggerInfo,
} from "obsidian";
import { rewriteTriggerRegion } from "../commands";
import { buildMarkerBadge } from "../settings/markerControls";
import { customMarkers, priorityMarkers } from "../settings/markerEditor";
import { autocompleteKeyError, type MarkerDef, type PluginSettings } from "../settings/types";
import { LIST_PREFIX, Matcher, matchListLine } from "./matcher";

/** The trigger column stops growing here; longer triggers end in an ellipsis. */
const MAX_TRIGGER_CHARS = 8;

/**
 * Marker autocomplete: lists markers while the text after a list bullet is the
 * autocomplete key plus a query, as in "- ;urg". Choosing one swaps key, query,
 * and any trigger right after them for the marker's trigger.
 */
export class MarkerSuggest extends EditorSuggest<MarkerDef> {
	/** Trigger column width in characters: the longest shown, up to MAX_TRIGGER_CHARS. */
	private triggerChars = 1;
	/** Last row shown while more markers match; drawn faded. */
	private fadedRow: MarkerDef | null = null;
	/** Trie for the current settings object; rebuilt when settings are replaced. */
	private cache: { settings: PluginSettings; matcher: Matcher } | null = null;

	constructor(
		app: App,
		private readonly getSettings: () => PluginSettings,
	) {
		super(app);
		// Few enough rows that the list never scrolls. Markers past the limit
		// are reached by typing; the footer says how many.
		this.limit = 6;
	}

	// Runs on every keystroke and cursor move: reads one line, and only an
	// anchored regex plus startsWith run before the key is known to be there.
	onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
		const { autocomplete, autocompleteKey: key } = this.getSettings().behavior;
		if (!autocomplete) return null;
		const line = editor.getLine(cursor.line);
		const prefix = LIST_PREFIX.exec(line);
		if (!prefix) return null;
		const keyAt = prefix[0].length;
		const queryAt = keyAt + key.length;
		if (cursor.ch < queryAt || !line.startsWith(key, keyAt)) return null;
		// Stored settings can predate validation; an empty key would open
		// the list on every bullet.
		if (autocompleteKeyError(key)) return null;
		const query = line.slice(queryAt, cursor.ch);
		if (/\s/.test(query)) return null;
		// Text that is exactly a trigger stays closed, so with key "!" Enter
		// after "- !!" starts a new bullet. The slice stops "- !!|!" from
		// matching "!!!".
		const match = this.matcher().matchAt(line.slice(0, cursor.ch), keyAt);
		if (match && match.offset + match.trigger.length === cursor.ch) return null;
		return { start: { line: cursor.line, ch: keyAt }, end: cursor, query };
	}

	getSuggestions(context: EditorSuggestContext): MarkerDef[] {
		const settings = this.getSettings();
		const query = context.query.toLowerCase();
		// Built-in markers first, in the settings order, then custom markers
		// in the order the settings list gives them.
		const ordered: MarkerDef[] = [
			...(settings.priority.enabled ? priorityMarkers(settings.markers) : []),
			...customMarkers(settings.markers),
		];
		const matches = ordered.filter(
			(def) =>
				def.trigger.toLowerCase().startsWith(query) ||
				def.label.toLowerCase().includes(query),
		);
		const shown = matches.slice(0, this.limit);
		const hidden = matches.length - shown.length;
		this.fadedRow = hidden > 0 ? (shown[shown.length - 1] ?? null) : null;
		this.setInstructions(
			hidden > 0 ? [{ command: `${hidden} more,`, purpose: "type to filter" }] : [],
		);
		let longest = 1;
		for (const def of shown) longest = Math.max(longest, def.trigger.length);
		this.triggerChars = Math.min(longest, MAX_TRIGGER_CHARS);
		return shown;
	}

	renderSuggestion(def: MarkerDef, el: HTMLElement): void {
		el.addClass("mod-complex", "mr-suggest-item");
		// Scopes the popup's styles (width, footer) without a :has selector.
		// The container only ever holds this list's rows.
		el.closest(".suggestion-container")?.addClass("mr-suggest");
		el.toggleClass("mr-suggest-item--faded", def === this.fadedRow);
		el.appendChild(buildMarkerBadge(def));
		el.createDiv({ cls: "suggestion-content" }).createDiv({
			cls: "suggestion-title",
			text: def.label,
		});
		const trigger = el
			.createDiv({ cls: "suggestion-aux" })
			.createSpan({ cls: "mr-suggest-trigger", text: def.trigger });
		trigger.setCssProps({ "--mr-trigger-chars": String(this.triggerChars) });
		if (def.trigger.length > MAX_TRIGGER_CHARS) {
			trigger.setAttribute("aria-label", def.trigger);
			trigger.setAttribute("data-tooltip-position", "right");
		}
	}

	selectSuggestion(def: MarkerDef): void {
		const context = this.context;
		if (!context) return;
		const { editor, start, end } = context;
		const line = editor.getLine(start.line);
		// A trigger already right after the query is replaced, like the apply
		// commands do: "- ;crit|!! task" becomes "- !!! |task".
		const existing = matchListLine(
			line.slice(0, start.ch) + line.slice(end.ch),
			this.matcher(),
		);
		let replacedTo = end.ch;
		// Same offset only: spaces after the query would shift the match.
		if (existing?.offset === start.ch) {
			replacedTo += existing.trigger.length;
			if (line[replacedTo] === " ") replacedTo++;
		}
		rewriteTriggerRegion(
			editor,
			start.line,
			line.slice(0, start.ch),
			line.slice(start.ch, replacedTo),
			`${def.trigger} `,
		);
		this.close();
	}

	private matcher(): Matcher {
		const settings = this.getSettings();
		if (this.cache?.settings !== settings) {
			this.cache = { settings, matcher: new Matcher(settings) };
		}
		return this.cache.matcher;
	}
}
