// Rewrites the trigger of a list line in the editor, for the commands and
// autocomplete.

import type { Editor } from "obsidian";
import type { MarkerDef } from "../settings/types";
import { LIST_PREFIX, type Matcher, matchListLine } from "./matcher";

export interface LineParts {
	/** Quote markers, bullet and checkbox: everything before the trigger. */
	prefix: string;
	existing: {
		def: MarkerDef;
		/** The trigger and the one space or tab after it, if any. */
		chunk: string;
	} | null;
}

/** The list prefix and the marker after it, or null when `text` isn't a list line. */
export function parseLine(text: string, matcher: Matcher): LineParts | null {
	const m = LIST_PREFIX.exec(text);
	if (!m) return null;
	const prefix = m[0];
	const match = matchListLine(text, matcher);
	if (!match) return { prefix, existing: null };
	// A trigger can end the line. Taking a space that isn't there would make
	// the range end past the line, and Obsidian doesn't clamp it: the
	// replacement would take the line break and join the next line.
	const after = match.offset + match.trigger.length;
	const end = text[after] === " " || text[after] === "\t" ? after + 1 : after;
	return { prefix, existing: { def: match.def, chunk: text.slice(match.offset, end) } };
}

/**
 * Rewrites the trigger region of a line while preserving cursor position
 * in the body. Uses replaceRange on just the changed range so CM6 keeps
 * the cursor stable when it's outside that range.
 */
export function rewriteTriggerRegion(
	editor: Editor,
	lineNum: number,
	oldPrefix: string,
	oldTriggerWithSpace: string,
	newTriggerWithSpace: string,
): void {
	const from = { line: lineNum, ch: oldPrefix.length };
	const to = {
		line: lineNum,
		ch: oldPrefix.length + oldTriggerWithSpace.length,
	};
	const cursor = editor.getCursor();
	editor.replaceRange(newTriggerWithSpace, from, to);

	const delta = newTriggerWithSpace.length - oldTriggerWithSpace.length;
	if (cursor.line === lineNum) {
		if (cursor.ch >= to.ch) {
			editor.setCursor({ line: lineNum, ch: cursor.ch + delta });
		} else if (cursor.ch > from.ch) {
			editor.setCursor({
				line: lineNum,
				ch: from.ch + newTriggerWithSpace.length,
			});
		} else {
			editor.setCursor(cursor);
		}
	}
}
