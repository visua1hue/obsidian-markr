import { WidgetType } from "@codemirror/view";
import type { PriorityId } from "../settings/types";
import { drawBadgeIcon, drawPriorityBadge, setBadgeTooltip } from "../theme/badge";
import type { MarkerCssVars } from "../theme/cssVars";

/** What the badge draws in place of the trigger text. */
export type BadgeContent =
	/** `fallback` shows while a vault icon's file is missing or still loading. */
	| { kind: "icon"; icon: string; fallback: string }
	| { kind: "priority"; id: PriorityId };

function sameContent(a: BadgeContent, b: BadgeContent): boolean {
	if (a.kind === "icon") {
		return b.kind === "icon" && a.icon === b.icon && a.fallback === b.fallback;
	}
	return b.kind === "priority" && a.id === b.id;
}

function sameVars(a: MarkerCssVars, b: MarkerCssVars): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

export class BadgeWidget extends WidgetType {
	constructor(
		private readonly defId: string,
		private readonly content: BadgeContent,
		private readonly label: string,
		private readonly tooltip: boolean,
		private readonly cssVars: MarkerCssVars,
	) {
		super();
	}

	eq(other: BadgeWidget): boolean {
		return (
			other.defId === this.defId &&
			sameContent(other.content, this.content) &&
			other.label === this.label &&
			other.tooltip === this.tooltip &&
			sameVars(other.cssVars, this.cssVars)
		);
	}

	toDOM(): HTMLElement {
		const el = createSpan();
		el.className = `mr-badge mr-badge-${this.defId} mr-colorized`;
		el.setCssProps(this.cssVars);
		if (this.content.kind === "icon") {
			drawBadgeIcon(el, this.content.icon, this.content.fallback);
		} else {
			drawPriorityBadge(el, this.content.id);
		}
		setBadgeTooltip(el, this.tooltip ? this.label : null);
		return el;
	}

	ignoreEvent(): boolean {
		return true;
	}
}
