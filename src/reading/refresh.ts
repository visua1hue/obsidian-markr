import { type App, MarkdownView } from "obsidian";
import type { PluginSettings } from "../settings/types";

/**
 * Whether a change from `before` to `after` changes what Reading view draws.
 * Live Preview needs no such check: updateOptions() rebuilds its decorations.
 */
export function readingViewChanged(before: PluginSettings, after: PluginSettings): boolean {
	return (
		before.markers !== after.markers ||
		before.priority.enabled !== after.priority.enabled ||
		before.behavior.showTooltips !== after.behavior.showTooltips ||
		before.performance.applyInReadingView !== after.performance.applyInReadingView
	);
}

/**
 * Renders every open note's Reading view again from its markdown. Without
 * this, a rendered item keeps its badge (the post-processor skips items it
 * marked) until the note renders again. Tabs not loaded yet are skipped:
 * they render with the current settings once opened.
 */
export function rerenderReadingViews(app: App): void {
	app.workspace.iterateAllLeaves((leaf) => {
		if (leaf.view instanceof MarkdownView) leaf.view.previewMode.rerender(true);
	});
}
