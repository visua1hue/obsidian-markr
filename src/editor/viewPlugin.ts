import {
	Decoration,
	type DecorationSet,
	type EditorView,
	ViewPlugin,
	type ViewUpdate,
} from "@codemirror/view";
import {
	type EditorSelection,
	type EditorState,
	RangeSetBuilder,
} from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { MarkerDef, PluginSettings } from "../settings/types";
import { Matcher, matchListLine } from "./matcher";
import { type BadgeContent, BadgeWidget } from "./widgets";
import { markerCssVars, markerStyleAttr } from "../theme/cssVars";

interface MarkerDecorations {
	line: Decoration;
	/** Badge styling over the raw trigger text. */
	mark: Decoration;
	/** Replace-widget: drawn priority marks or the marker's icon. */
	widget: Decoration | null;
}

function buildMarkerDecorations(
	def: MarkerDef,
	showTooltips: boolean,
): MarkerDecorations {
	const badgeBg =
		def.badgeBg ??
		(def.kind === "priority" ? "var(--mr-marker-bg)" : undefined);
	const cssVars = markerCssVars(def.color, badgeBg, def.badgeBgDark);
	const style = markerStyleAttr(def.color, badgeBg, def.badgeBgDark);
	const content: BadgeContent | null =
		def.kind === "priority"
			? { kind: "priority", id: def.id }
			: def.icon
				? { kind: "icon", icon: def.icon, fallback: def.trigger }
				: null;

	return {
		line: Decoration.line({
			attributes: { class: `mr-line mr-line-${def.id} mr-colorized`, style },
		}),
		mark: Decoration.mark({
			attributes: { class: `mr-badge mr-badge-${def.id} mr-colorized`, style },
		}),
		widget: content
			? Decoration.replace({
					widget: new BadgeWidget(
						def.id,
						content,
						def.label,
						showTooltips,
						cssVars,
					),
				})
			: null,
	};
}

/** A trigger range drawn as a widget while hidden. */
interface TriggerRange {
	from: number;
	to: number;
}

/** True when any cursor or selection touches [from, to], edges included. */
function touches(selection: EditorSelection, from: number, to: number): boolean {
	return selection.ranges.some((r) => r.from <= to && r.to >= from);
}

/**
 * True when Obsidian's parser puts `pos` in a code block or a `%%` comment,
 * where Reading view renders no list. Node names are Obsidian's token classes
 * joined by "_", such as "hmd-codeblock" or "comment_list-1".
 */
function inCodeOrComment(state: EditorState, pos: number): boolean {
	const tokens = syntaxTree(state).resolveInner(pos, 1).name.split("_");
	return tokens.includes("hmd-codeblock") || tokens.includes("comment");
}

/** Positions of the triggers the selection reveals, as a comparable key. */
function revealKey(triggers: readonly TriggerRange[], state: EditorState): string {
	return triggers
		.filter((t) => touches(state.selection, t.from, t.to))
		.map((t) => t.from)
		.join(",");
}

export function buildMarkrExtension(getSettings: () => PluginSettings) {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			matcher: Matcher;
			settingsRef: PluginSettings;
			/** Built once per marker per settings object, reused on every line. */
			markerDecorations = new Map<string, MarkerDecorations>();
			/** Widget triggers in the last build, valid until the doc changes. */
			triggers: TriggerRange[] = [];
			/** revealKey() of the last build. */
			revealed = "";

			constructor(view: EditorView) {
				this.settingsRef = getSettings();
				this.matcher = new Matcher(this.settingsRef);
				this.decorations = this.build(view);
			}

			update(u: ViewUpdate): void {
				const currentSettings = getSettings();
				const settingsChanged = currentSettings !== this.settingsRef;

				if (settingsChanged) {
					this.settingsRef = currentSettings;
					this.matcher = new Matcher(currentSettings);
					this.markerDecorations.clear();
				}

				// A trigger shows as text only while the selection touches it, so
				// cursor moves that reveal or hide no trigger skip the rebuild. A
				// doc change rebuilds anyway, which keeps the stored ranges valid.
				const revealChanged =
					u.selectionSet &&
					!u.docChanged &&
					currentSettings.behavior.hideMarkerWhenCursorAway &&
					revealKey(this.triggers, u.state) !== this.revealed;

				// The parser can finish visible lines after the update that
				// showed them, which changes what inCodeOrComment() reports.
				const treeChanged = syntaxTree(u.startState) !== syntaxTree(u.state);

				if (
					!settingsChanged &&
					!u.docChanged &&
					!u.viewportChanged &&
					!revealChanged &&
					!treeChanged
				) {
					return;
				}

				this.decorations = this.build(u.view);
			}

			destroy(): void {}

			private decorationsFor(def: MarkerDef): MarkerDecorations {
				let decorations = this.markerDecorations.get(def.id);
				if (!decorations) {
					decorations = buildMarkerDecorations(
						def,
						this.settingsRef.behavior.showTooltips,
					);
					this.markerDecorations.set(def.id, decorations);
				}
				return decorations;
			}

			private build(view: EditorView): DecorationSet {
				const builder = new RangeSetBuilder<Decoration>();
				const hideOnCursor =
					this.settingsRef.behavior.hideMarkerWhenCursorAway;
				const selection = view.state.selection;
				this.triggers = [];

				const seenLines = new Set<number>();

				for (const { from, to } of view.visibleRanges) {
					let pos = from;

					while (pos <= to) {
						const line = view.state.doc.lineAt(pos);

						if (seenLines.has(line.number)) {
							pos = line.to + 1;
							continue;
						}

						seenLines.add(line.number);

						const match = matchListLine(line.text, this.matcher);
						const markerFrom = line.from + (match?.offset ?? 0);
						if (match && !inCodeOrComment(view.state, markerFrom)) {
							const decorations = this.decorationsFor(match.def);
							const markerTo = markerFrom + match.trigger.length;
							const showWidget =
								decorations.widget !== null &&
								!(hideOnCursor && touches(selection, markerFrom, markerTo));
							if (decorations.widget) {
								this.triggers.push({ from: markerFrom, to: markerTo });
							}

							builder.add(line.from, line.from, decorations.line);
							builder.add(
								markerFrom,
								markerTo,
								showWidget && decorations.widget
									? decorations.widget
									: decorations.mark,
							);
						}

						pos = line.to + 1;
					}
				}

				this.revealed = hideOnCursor ? revealKey(this.triggers, view.state) : "";
				return builder.finish();
			}
		},
		{ decorations: (v) => v.decorations },
	);
}
