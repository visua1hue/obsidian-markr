import type { ColorPair, MarkerColor } from "../settings/types";
import { autoBandColor, type ThemeMode } from "./autoBand";

export type MarkerCssVars = {
	"--mr-marker-bg-light": string;
	"--mr-marker-fg-light": string;
	"--mr-marker-bg-dark": string;
	"--mr-marker-fg-dark": string;
	[key: string]: string;
};

function resolveColor(color: MarkerColor): {
	light: ColorPair;
	dark: ColorPair;
} {
	if (color.kind === "single")
		return { light: color.value, dark: color.value };
	// Each dark slot falls back to its light one, so a marker only stores the
	// dark colors the user picked.
	return {
		light: color.light,
		dark: {
			bg: color.dark.bg ?? color.light.bg,
			fg: color.dark.fg ?? color.light.fg,
		},
	};
}

/** An icon color left unset follows the theme's text color in both modes. */
const THEME_TEXT = "var(--text-normal)";

// Wrapped in a variable so turning "Automatic background tint" off can swap in
// a grey from CSS (body.mr-auto-tint-off) without re-rendering every line.
function autoBand(fg: string | undefined, mode: ThemeMode): string {
	return `var(--mr-auto-tint, ${autoBandColor(fg, mode)})`;
}

/**
 * Inline CSS variables for a marker. The badge background is written per mode
 * (--mr-badge-bg-light / -dark); styles.css picks the active one into
 * --mr-badge-bg, with dark falling back to light.
 */
export function markerCssVars(
	color: MarkerColor,
	badgeBg?: string,
	badgeBgDark?: string,
): MarkerCssVars {
	const c = resolveColor(color);
	const vars: MarkerCssVars = {
		"--mr-marker-bg-light": c.light.bg ?? autoBand(c.light.fg, "light"),
		"--mr-marker-fg-light": c.light.fg ?? THEME_TEXT,
		"--mr-marker-bg-dark": c.dark.bg ?? autoBand(c.dark.fg, "dark"),
		"--mr-marker-fg-dark": c.dark.fg ?? THEME_TEXT,
	};
	if (badgeBg !== undefined) vars["--mr-badge-bg-light"] = badgeBg;
	if (badgeBgDark !== undefined) vars["--mr-badge-bg-dark"] = badgeBgDark;
	return vars;
}

export function markerStyleAttr(
	color: MarkerColor,
	badgeBg?: string,
	badgeBgDark?: string,
): string {
	return Object.entries(markerCssVars(color, badgeBg, badgeBgDark))
		.map(([key, value]) => `${key}: ${value};`)
		.join(" ");
}
