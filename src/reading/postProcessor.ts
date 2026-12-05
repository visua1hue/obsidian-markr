import type { MarkdownPostProcessorContext } from "obsidian";
import { drawIcon } from "../icons/vaultIcons";
import type { PluginSettings } from "../settings/types";
import {
	LIST_PREFIX,
	Matcher,
	type MatchResult,
	matchListLine,
} from "../editor/matcher";
import { markerCssVars } from "../theme/cssVars";
import { drawPriorityGlyph } from "../theme/priorityGlyph";

/** Marker set on a processed <li> so a re-run of the post-processor (Obsidian
   may invoke it on the same DOM after a re-render) doesn't strip text twice
   or stack a second badge. */
const PROCESSED_ATTR = "data-mr-row";

type RowKind = "task" | "bullet" | "numbered";

interface RowTarget {
	li: HTMLLIElement;
	kind: RowKind;
	/** Element whose direct children hold this item's visible label run. The
     <li> itself in tight lists; the leading <p> child in loose lists. */
	contentHost: HTMLElement;
	/** Task-checkbox <input>, when this item is a task. Stays as a sibling of
     .mr-rv-row inside contentHost — the row is inserted immediately after
     it, so the tint never paints under the checkbox. */
	checkbox: HTMLInputElement | null;
}

export function buildPostProcessor(getSettings: () => PluginSettings) {
	// Obsidian calls the post-processor once per rendered section; build the
	// trie once per settings object, as the editor extension does.
	let cache: { settings: PluginSettings; matcher: Matcher } | null = null;
	/** The note split into lines, kept while sections of one render share it. */
	let source: { text: string; lines: string[] } | null = null;

	return (el: HTMLElement, ctx: MarkdownPostProcessorContext): void => {
		const settings = getSettings();
		if (!settings.performance.applyInReadingView) return;
		if (cache?.settings !== settings) {
			cache = { settings, matcher: new Matcher(settings) };
		}
		const { matcher } = cache;

		// The item's markdown line, or null where Obsidian gives no section
		// info (embeds, hover previews) or the line isn't a list line.
		const sourceLine = (li: HTMLLIElement): string | null => {
			const attr = li.getAttribute("data-line");
			const info = ctx.getSectionInfo(el);
			if (attr === null || !info) return null;
			if (source?.text !== info.text) {
				source = { text: info.text, lines: info.text.split("\n") };
			}
			const line = source.lines[info.lineStart + Number(attr)];
			return line !== undefined && LIST_PREFIX.test(line) ? line : null;
		};

		el.querySelectorAll<HTMLLIElement>("li").forEach((li) => {
			renderRow(li, matcher, settings, sourceLine);
		});
	};
}

function renderRow(
	li: HTMLLIElement,
	matcher: Matcher,
	settings: PluginSettings,
	sourceLine: (li: HTMLLIElement) => string | null,
): void {
	if (li.hasAttribute(PROCESSED_ATTR)) return;

	const target = describe(li);
	if (!target) return;

	const leadText = firstLabelTextNode(target.contentHost, target.checkbox);
	if (!leadText || !leadText.textContent) return;

	const match = matchTrigger(leadText.textContent, matcher);
	if (!match) return;

	// Rendered text loses markdown: "==! x==", "\! x" and "&#33; x" all start
	// with "!". Live Preview matches the markdown line, so match it here too.
	const line = sourceLine(li);
	if (line !== null && matchListLine(line, matcher)?.trigger !== match.trigger) {
		return;
	}

	stripTrigger(leadText, match);

	const row = buildRow(target, match);
	const badge = buildBadge(match, settings);

	placeBadge(row, badge);

	li.setAttribute(PROCESSED_ATTR, target.kind);

	// Always apply color vars so CSS rules for hasNested cases can use
	// --mr-marker-bg (task >p band, numbered neg-margin extension).
	li.classList.add("mr-colorized", `mr-line-${match.def.id}`);
	li.setCssProps(markerCssVars(match.def.color));

	// mr-rv-li: full-band on <li> only for single-line items (pCount ≤ 1, no
	// nested list, no <br> after the label). Other items keep band scoped to
	// label row only (task → lead <p> or 1lh ::before; others → .mr-rv-row) to
	// avoid tinting nested content or the item's next lines, as Live Preview.
	const pCount = li.querySelectorAll(":scope > p").length;
	const hasNested = !!li.querySelector(":scope > ul, :scope > ol");
	const hasLineBreak = row.nextSibling?.nodeName === "BR";
	if (pCount <= 1 && !hasNested && !hasLineBreak) {
		li.classList.add("mr-rv-li");
	}
	// Marked so a loose task's lead-<p> band can stop at the first line.
	if (hasLineBreak) li.classList.add("mr-rv-break");
	// No <p> child: a tight list item. Marked here so styles.css needs no :has.
	if (pCount === 0) li.classList.add("mr-rv-tight");
}

/* ------------------------------------------------------------------------ */
/* Structure                                                                */
/* ------------------------------------------------------------------------ */

function describe(li: HTMLLIElement): RowTarget | null {
	let contentHost: HTMLElement = li;
	let checkbox = directCheckbox(li);

	if (!checkbox) {
		const leadP = findLeadParagraph(li);
		if (leadP) {
			contentHost = leadP;
			checkbox = directCheckbox(leadP);
		}
	}

	const inOl = li.parentElement?.tagName === "OL";
	const kind: RowKind = checkbox ? "task" : inOl ? "numbered" : "bullet";

	return { li, kind, contentHost, checkbox };
}

function directCheckbox(host: Element): HTMLInputElement | null {
	return host.querySelector<HTMLInputElement>(
		":scope > input.task-list-item-checkbox",
	);
}

function findLeadParagraph(li: HTMLLIElement): HTMLElement | null {
	for (const child of Array.from(li.children)) {
		const tag = child.tagName;
		if (tag === "UL" || tag === "OL") return null;
		if (tag === "P") return child as HTMLElement;
	}
	return null;
}

/* ------------------------------------------------------------------------ */
/* Match + strip                                                            */
/* ------------------------------------------------------------------------ */

function matchTrigger(
	text: string,
	matcher: Matcher,
): (MatchResult & { triggerEnd: number; skipSpace: number }) | null {
	const leading = /^\s*/.exec(text)![0].length;
	const firstChar = text[leading];
	if (!firstChar || !matcher.firstCharSet().has(firstChar)) return null;

	const match = matcher.matchAt(text, leading);
	if (!match) return null;
	const triggerEnd = match.offset + match.trigger.length;
	const after = text[triggerEnd];
	if (after !== undefined && !/\s/.test(after)) return null;

	const skipSpace = after === " " ? 1 : 0;
	return { ...match, triggerEnd, skipSpace };
}

function stripTrigger(
	leadText: Text,
	match: { triggerEnd: number; skipSpace: number },
): void {
	leadText.textContent = (leadText.textContent ?? "").slice(
		match.triggerEnd + match.skipSpace,
	);
}

/* ------------------------------------------------------------------------ */
/* Badge                                                                    */
/* ------------------------------------------------------------------------ */

function buildBadge(match: MatchResult, settings: PluginSettings): HTMLElement {
	const badge = createSpan();
	badge.className = `mr-badge mr-badge-rv mr-badge-${match.def.id} mr-colorized`;
	const badgeBg =
		match.def.badgeBg ??
		(match.def.kind === "priority" ? "var(--mr-marker-bg)" : undefined);
	badge.setCssProps(markerCssVars(match.def.color, badgeBg, match.def.badgeBgDark));

	if (match.def.kind === "priority") {
		badge.classList.add("mr-badge-drawn");
		badge.appendChild(drawPriorityGlyph(match.def.id));
	} else if (match.def.icon) {
		const { trigger } = match;
		drawIcon(badge, match.def.icon, {
			drawn: (el) => el.addClass("mr-badge-icon"),
			missing: (el) => {
				el.removeClass("mr-badge-icon");
				el.setText(trigger);
			},
		});
	} else {
		badge.textContent = match.trigger;
	}

	if (settings.behavior.showTooltips) {
		badge.setAttribute("aria-label", match.def.label);
		badge.setAttribute("data-tooltip-position", "top");
	} else {
		badge.setAttribute("aria-hidden", "true");
	}

	return badge;
}

/* ------------------------------------------------------------------------ */
/* Row                                                                      */
/* ------------------------------------------------------------------------ */

/* The .mr-rv-row is injected where the item's inline label text used to be, so
   it MUST stay layout-neutral — its CSS carries zero vertical margin/padding/
   transform (the tint band is an inset box-shadow). That is what keeps tight
   (<li>) and loose (lead <p>) lists rendering with identical spacing and matches
   Live Preview; never give this element a vertical box. See styles.css. */
function buildRow(target: RowTarget, match: MatchResult): HTMLElement {
	const row = createSpan();
	row.className = `mr-rv-row mr-rv-row--${target.kind} mr-line-${match.def.id} mr-colorized`;
	row.setCssProps(markerCssVars(match.def.color));

	if (
		target.kind === "task" &&
		target.checkbox &&
		target.checkbox.parentNode === target.contentHost
	) {
		return assembleTaskRow(target, row);
	}
	return assemblePlainRow(target, row);
}

function assembleTaskRow(target: RowTarget, row: HTMLElement): HTMLElement {
	const checkbox = target.checkbox!;
	// Insert row immediately after the checkbox; Obsidian's native checkbox
	// CSS selector (ul > li.task-list-item > p > .task-list-item-checkbox)
	// remains unbroken since the checkbox stays in its original parent.
	target.contentHost.insertBefore(row, checkbox.nextSibling);

	let node: ChildNode | null = row.nextSibling;
	while (node && !isBlockBoundary(node)) {
		const next = node.nextSibling;
		row.appendChild(node);
		node = next;
	}
	return row;
}

function assemblePlainRow(target: RowTarget, row: HTMLElement): HTMLElement {
	const anchor = firstLabelAnchor(target.contentHost);
	target.contentHost.insertBefore(row, anchor);

	let node: ChildNode | null = row.nextSibling;
	while (node && !isBlockBoundary(node)) {
		const next = node.nextSibling;
		row.appendChild(node);
		node = next;
	}
	return row;
}

function firstLabelAnchor(host: HTMLElement): Node | null {
	for (const child of Array.from(host.childNodes)) {
		if (child.nodeType === Node.ELEMENT_NODE) {
			const el = child as Element;
			if (
				el.classList.contains("list-bullet") ||
				el.classList.contains("list-collapse-indicator")
			) {
				continue;
			}
		}
		return child;
	}
	return null;
}

function placeBadge(row: HTMLElement, badge: HTMLElement): void {
	row.insertBefore(badge, row.firstChild);
}

/* ------------------------------------------------------------------------ */
/* Traversal helpers                                                        */
/* ------------------------------------------------------------------------ */

function firstLabelTextNode(
	host: Element,
	checkbox: HTMLInputElement | null,
): Text | null {
	for (const child of Array.from(host.childNodes)) {
		if (child === checkbox) continue;
		if (child.nodeType === Node.TEXT_NODE) {
			const t = child as Text;
			if ((t.textContent ?? "").trim().length > 0) return t;
			continue;
		}
		if (child.nodeType !== Node.ELEMENT_NODE) continue;

		const childEl = child as Element;
		if (SKIP_INSIDE_LABEL.has(childEl.tagName)) continue;
		if (
			childEl.classList.contains("mr-badge") ||
			childEl.classList.contains("mr-rv-row")
		) {
			continue;
		}
		const inner = firstLabelTextNode(childEl, null);
		if (inner) return inner;
	}
	return null;
}

const SKIP_INSIDE_LABEL = new Set([
	"UL",
	"OL",
	"BR",
	"HR",
	"PRE",
	"TABLE",
	"BLOCKQUOTE",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
]);

const BLOCK_BOUNDARY_TAGS = new Set([
	"UL",
	"OL",
	"P",
	"DIV",
	"BLOCKQUOTE",
	"PRE",
	"TABLE",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
	"BR",
]);

function isBlockBoundary(node: Node): boolean {
	return (
		node.nodeType === Node.ELEMENT_NODE &&
		BLOCK_BOUNDARY_TAGS.has((node as Element).tagName)
	);
}
