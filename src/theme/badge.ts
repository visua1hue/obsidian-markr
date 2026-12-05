// A marker's badge, the same in Live Preview, Reading view, settings and
// autocomplete: its colors, and what it draws. Callers own the element, its
// classes and its tooltip.

import { drawIcon, forgetIcon } from "../icons/vaultIcons";
import type { MarkerDef, PriorityId } from "../settings/types";
import { markerCssVars, type MarkerCssVars } from "./cssVars";
import { drawPriorityGlyph } from "./priorityGlyph";

/**
 * A marker's inline CSS variables, badge colors included. A priority badge
 * without its own color takes the band color.
 */
export function badgeCssVars(def: MarkerDef): MarkerCssVars {
	const badgeBg = def.badgeBg ?? (def.kind === "priority" ? "var(--mr-marker-bg)" : undefined);
	return markerCssVars(def.color, badgeBg, def.badgeBgDark);
}

/** Draws `!`, `!!` or `!!!` as bars into `badge`. */
export function drawPriorityBadge(badge: HTMLElement, id: PriorityId): void {
	badge.addClass("mr-badge-drawn");
	badge.appendChild(drawPriorityGlyph(id));
}

/**
 * Draws `icon` into `badge`. `text` shows while there is no icon, and while a
 * vault icon's file is missing or still loading.
 */
export function drawBadgeIcon(badge: HTMLElement, icon: string | null, text: string): void {
	const showText = (el: HTMLElement) => {
		el.removeClass("mr-badge-icon");
		el.setText(text);
	};
	if (!icon) {
		forgetIcon(badge);
		showText(badge);
		return;
	}
	drawIcon(badge, icon, { drawn: (el) => el.addClass("mr-badge-icon"), missing: showText });
}

/** Draws a marker's badge content: the priority bars, else its icon or `text`. */
export function drawBadgeContent(badge: HTMLElement, def: MarkerDef, text: string): void {
	if (def.kind === "priority") drawPriorityBadge(badge, def.id);
	else drawBadgeIcon(badge, def.icon, text);
}

/** The label as a tooltip, or null to hide the badge from screen readers. */
export function setBadgeTooltip(badge: HTMLElement, label: string | null): void {
	if (label === null) {
		badge.setAttribute("aria-hidden", "true");
		return;
	}
	badge.setAttribute("aria-label", label);
	badge.setAttribute("data-tooltip-position", "top");
}

/**
 * Settings chips are a fixed square, so a long custom trigger shows its first
 * character there; the full trigger is in the input beside it.
 */
export function chipText(trigger: string): string {
	return Array.from(trigger)[0] ?? "";
}

/** A marker's badge as a fixed-size chip, as settings rows and autocomplete show it. */
export function buildChipBadge(marker: MarkerDef): HTMLElement {
	const badge = createSpan();
	badge.className = `mr-badge mr-badge--settings mr-colorized mr-badge-${marker.id}`;
	badge.setCssProps(badgeCssVars(marker));
	setBadgeTooltip(badge, null);
	drawBadgeContent(badge, marker, chipText(marker.trigger));
	return badge;
}
