// Automatic band color: a pastel derived from the icon color.
//
// Lowering the icon color's opacity alone gives muddy bands for dark or
// saturated colors. Instead the hue is kept, and lightness and chroma are set
// in OKLCH, so every automatic band has the same soft lightness. Computed in
// TS rather than CSS `oklch(from …)` so older mobile WebViews render it too.

export type ThemeMode = "light" | "dark";

/** Lightness, and chroma as a share of the icon color's chroma. */
const AUTO_BAND: Record<ThemeMode, { l: number; c: number }> = {
	light: { l: 0.88, c: 0.6 },
	dark: { l: 0.5, c: 0.7 },
};

const cache = new Map<string, string>();

/** Stand-in for an icon color that follows the theme text: a hueless grey. */
const NEUTRAL = "#808080";

/**
 * Hex band color for `fg` (#rgb or #rrggbb), or a neutral grey when `fg` is
 * undefined (icon color follows the theme). Unparseable input is returned as is.
 */
export function autoBandColor(fgOrUndefined: string | undefined, mode: ThemeMode): string {
	const fg = fgOrUndefined ?? NEUTRAL;
	const key = `${mode}:${fg}`;
	const hit = cache.get(key);
	if (hit !== undefined) return hit;

	const rgb = parseHex(fg);
	const result = rgb ? toHex(pastel(rgb, AUTO_BAND[mode])) : fg;
	cache.set(key, result);
	return result;
}

type Rgb = [number, number, number];

function pastel(rgb: Rgb, target: { l: number; c: number }): Rgb {
	const [, a, b] = linearToOklab(rgb.map(toLinear) as Rgb);
	// Scaling a and b scales chroma and keeps the hue. Out-of-gamut results are
	// clipped per channel in fromLinear, the same as the browser renders
	// `oklch(from …)` into sRGB.
	return oklabToLinear([target.l, a * target.c, b * target.c]).map(fromLinear) as Rgb;
}

function parseHex(hex: string): Rgb | null {
	const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
	const digits = m?.[1];
	if (!digits) return null;
	const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
	return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
}

function toHex(rgb: Rgb): string {
	return (
		"#" +
		rgb
			.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0"))
			.join("")
	);
}

function toLinear(v: number): number {
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function fromLinear(v: number): number {
	const c = Math.min(1, Math.max(0, v));
	return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

// OKLab matrices from Björn Ottosson, https://bottosson.github.io/posts/oklab/
function linearToOklab([r, g, b]: Rgb): Rgb {
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

function oklabToLinear([L, a, b]: Rgb): Rgb {
	const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
	const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
	const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
}
