// Turns an SVG file from the vault into a marker icon: cleaned, recolored to
// currentColor and scaled into a 0 0 100 100 box, the same box Obsidian draws
// its own icons in. The result is inserted as elements, never as markup.

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** The viewBox an icon is drawn in, the same as Obsidian's icons. */
export const ICON_BOX = 100;

/** Larger sources are refused before parsing. */
const MAX_SOURCE_LENGTH = 200_000;
/** More elements than this are refused after parsing. */
const MAX_ELEMENTS = 2_000;

// Shapes and the structure they need. Anything else is dropped with its
// children: script, foreignObject, image, animation, links and editor metadata.
const ALLOWED_ELEMENTS = new Set([
	"svg", "g", "defs", "symbol", "use",
	"path", "circle", "ellipse", "line", "polyline", "polygon", "rect",
	"text", "tspan", "textPath",
	"clipPath", "mask", "pattern", "marker",
	"linearGradient", "radialGradient", "stop",
]);

const COLOR_PROPS = ["fill", "stroke", "stop-color", "color", "flood-color", "lighting-color"];

// Presentation attributes the root <svg> passes to its children. They move to
// the wrapper <g> so they keep applying once the root is gone.
const INHERITED_ROOT_ATTRS = [
	"fill", "fill-opacity", "fill-rule", "clip-rule", "opacity",
	"stroke", "stroke-opacity", "stroke-linecap",
	"stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "style",
];

// Attributes that draw shapes, by lowercased local name. Anything else goes,
// such as event handlers, cursor and filter, which could load a file.
const ALLOWED_ATTRS = new Set([
	"id", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr",
	"width", "height", "points", "pathlength", "transform", "viewbox", "preserveaspectratio",
	"fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
	"stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray",
	"stroke-dashoffset", "opacity", "color", "stop-color", "stop-opacity", "offset",
	"vector-effect", "paint-order", "shape-rendering", "visibility", "display",
	"href", "clip-path", "clip-rule", "mask", "marker-start", "marker-mid", "marker-end",
	"gradientunits", "gradienttransform", "spreadmethod", "patternunits",
	"patterncontentunits", "patterntransform", "maskunits", "maskcontentunits",
	"clippathunits", "markerwidth", "markerheight", "markerunits", "refx", "refy", "orient",
	"dx", "dy", "rotate", "textlength", "lengthadjust", "startoffset", "text-anchor",
	"dominant-baseline", "font-family", "font-size", "font-weight", "font-style",
	"letter-spacing", "style",
]);

/**
 * A value that could load a file: a url() to anything but a fragment in the
 * same SVG, image-set(), or a CSS escape, which can spell `url(` without the
 * letters (`u\72l(`).
 */
const EXTERNAL_URL = /\\|image-set|url\(\s*(?!['"]?#)/i;
const FRAGMENT_URL = /url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g;

function parseSvg(source: string): SVGSVGElement {
	if (source.length > MAX_SOURCE_LENGTH) throw new Error("the file is larger than 200 KB");
	const doc = new DOMParser().parseFromString(source, "image/svg+xml");
	const root = doc.documentElement;
	if (doc.getElementsByTagName("parsererror").length > 0) {
		throw new Error("the file isn't valid SVG");
	}
	if (!root.instanceOf(SVGSVGElement)) {
		throw new Error("the file has no <svg> root");
	}
	if (root.getElementsByTagName("*").length > MAX_ELEMENTS) {
		throw new Error("the file has more than 2000 elements");
	}
	return root;
}

/**
 * Copies the rules of <style> elements onto the elements they match, then
 * removes the <style> elements. A <style> inside inline SVG applies to the
 * whole page, so it can't stay. Specificity is ignored, rules apply in source
 * order and never override an element's own style attribute.
 */
function inlineStyleSheets(root: Element): void {
	const styles = Array.from(root.getElementsByTagName("style"));
	for (const style of styles) {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(style.textContent ?? "");
		const own = new Map<Element, Set<string>>();
		for (const rule of Array.from(sheet.cssRules)) {
			if (!(rule instanceof CSSStyleRule)) continue;
			let matches: Element[];
			try {
				matches = Array.from(root.querySelectorAll(rule.selectorText));
			} catch {
				// A selector the DOM can't run, such as a vendor pseudo-class.
				continue;
			}
			for (const el of matches) {
				if (!el.instanceOf(SVGElement)) continue;
				let set = own.get(el);
				if (!set) {
					set = new Set(Array.from(el.style));
					own.set(el, set);
				}
				for (const prop of Array.from(rule.style)) {
					if (set.has(prop)) continue;
					el.style.setProperty(prop, rule.style.getPropertyValue(prop));
				}
			}
		}
		style.remove();
	}
}

const TEXT_ELEMENTS = new Set(["text", "tspan", "textPath"]);

/**
 * Drops elements and attributes that could run code or load files. Only
 * allowlisted attributes stay, so classes, which would pick up the page's
 * styles once the SVG is inline, go too.
 */
function stripUnsafe(root: Element): void {
	const walk = (el: Element): void => {
		for (const node of Array.from(el.childNodes)) {
			if (!node.instanceOf(Element)) {
				// Comments, and the whitespace between tags. Text elements keep their text.
				if (!TEXT_ELEMENTS.has(el.localName) || node.nodeType !== Node.TEXT_NODE) node.remove();
				continue;
			}
			if (node.namespaceURI !== SVG_NS || !ALLOWED_ELEMENTS.has(node.localName)) {
				node.remove();
				continue;
			}
			walk(node);
		}
		for (const attr of Array.from(el.attributes)) {
			const name = attr.localName.toLowerCase();
			if (name === "style") continue;
			const foreign = attr.namespaceURI !== null && attr.namespaceURI !== XLINK_NS;
			const externalHref = name === "href" && !attr.value.trim().startsWith("#");
			if (foreign || !ALLOWED_ATTRS.has(name) || externalHref || EXTERNAL_URL.test(attr.value)) {
				el.removeAttributeNode(attr);
			}
		}
		if (!el.instanceOf(SVGElement)) return;
		// Only the declarations that load a file go, the rest of the style stays.
		// The browser has parsed these already, so escapes are resolved here.
		for (const prop of Array.from(el.style)) {
			if (EXTERNAL_URL.test(el.style.getPropertyValue(prop))) el.style.removeProperty(prop);
		}
		if (el.style.length === 0) el.removeAttribute("style");
	};
	walk(root);
}

function isPaint(value: string): boolean {
	const v = value.trim().toLowerCase();
	return v !== "" && v !== "none" && v !== "currentcolor" && !v.startsWith("url(")
		&& v !== "inherit" && v !== "transparent";
}

/** Sets every color to currentColor so the marker's icon color applies. */
function recolor(root: Element): void {
	const els = [root, ...Array.from(root.querySelectorAll("*"))];
	for (const el of els) {
		for (const prop of COLOR_PROPS) {
			const value = el.getAttribute(prop);
			if (value !== null && isPaint(value)) el.setAttribute(prop, "currentColor");
		}
		if (!el.instanceOf(SVGElement)) continue;
		// Every color property is also a presentation attribute. Moving it
		// there keeps one place to rewrite, and the style no longer wins over it.
		for (const prop of COLOR_PROPS) {
			if (!isPaint(el.style.getPropertyValue(prop))) continue;
			el.style.removeProperty(prop);
			el.setAttribute(prop, "currentColor");
		}
		if (el.style.length === 0) el.removeAttribute("style");
	}
}

/**
 * Renames every id under `root` and the url(#id) and href="#id" references to
 * it. Used so two icons, or two copies of one, never resolve each other's
 * gradients, clip paths or <use> targets.
 */
export function renameIds(root: Element, rename: (id: string) => string): void {
	const ids = new Map<string, string>();
	for (const el of Array.from(root.querySelectorAll("[id]"))) {
		const to = rename(el.id);
		ids.set(el.id, to);
		el.id = to;
	}
	if (ids.size === 0) return;
	const els = [root, ...Array.from(root.querySelectorAll("*"))];
	for (const el of els) {
		for (const attr of Array.from(el.attributes)) {
			let value = attr.value.replace(FRAGMENT_URL, (match, _q: string, id: string) => {
				const to = ids.get(id);
				return to === undefined ? match : `url(#${to})`;
			});
			const target = attr.localName === "href" && value.startsWith("#") ? ids.get(value.slice(1)) : undefined;
			if (target !== undefined) value = `#${target}`;
			if (value !== attr.value) attr.value = value;
		}
	}
}

/** The root's viewBox, else its width and height. */
function viewBoxOf(root: Element): { x: number; y: number; w: number; h: number } {
	const parts = (root.getAttribute("viewBox") ?? "")
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	const [x = NaN, y = NaN, w = NaN, h = NaN] = parts;
	if (parts.length === 4 && parts.every(Number.isFinite) && w > 0 && h > 0) {
		return { x, y, w, h };
	}
	const width = parseFloat(root.getAttribute("width") ?? "");
	const height = parseFloat(root.getAttribute("height") ?? "");
	if (width > 0 && height > 0) return { x: 0, y: 0, w: width, h: height };
	throw new Error("the file has no viewBox or size");
}

/** Lucide draws on a 24 unit grid; Obsidian's --icon-stroke is meant for it. */
const LUCIDE_GRID = 24;
/** The longest side Lucide shapes reach: 24 units less 2 of padding per side, in ICON_BOX units. */
const LUCIDE_CONTENT = (20 / LUCIDE_GRID) * ICON_BOX;

/**
 * Drops every stroke width the file sets, so lines take Obsidian's icon
 * stroke like built-in icons do (see importSvg).
 */
function dropStrokeWidths(root: Element): void {
	const els = [root, ...Array.from(root.querySelectorAll("*"))];
	for (const el of els) {
		el.removeAttribute("stroke-width");
		if (!el.instanceOf(SVGElement)) continue;
		el.style.removeProperty("stroke-width");
		if (el.style.length === 0) el.removeAttribute("style");
	}
}

/**
 * The icon as one <g> that centers and scales the file's shapes into the
 * 0 0 100 100 box. `idPrefix` keeps the file's ids apart from other icons on
 * the page. Throws with the reason the file can't be used.
 */
export function importSvg(source: string, idPrefix: string): SVGGElement {
	const root = parseSvg(source);
	const box = viewBoxOf(root);
	inlineStyleSheets(root);
	stripUnsafe(root);
	recolor(root);
	dropStrokeWidths(root);
	renameIds(root, (id) => `${idPrefix}-${id}`);

	const doc = root.ownerDocument;
	const g = doc.createElementNS(SVG_NS, "g");
	// SVG's own defaults. The <svg class="svg-icon"> the icon is drawn in
	// carries Obsidian's icon styles (no fill, a 2px stroke), which would
	// otherwise reach shapes that rely on the defaults.
	g.setAttribute("fill", "currentColor");
	g.setAttribute("stroke", "none");
	for (const name of INHERITED_ROOT_ATTRS) {
		const value = root.getAttribute(name);
		if (value !== null) g.setAttribute(name, value);
	}
	g.append(...Array.from(root.childNodes));
	if (g.querySelector("*") === null) throw new Error("the file has no shapes");

	// Scale the drawn shapes, not the file's canvas: files pad their shapes
	// differently, and Lucide fills up to 20 of its 24 units.
	const bounds = shapeBounds(g) ?? box;
	const scale = LUCIDE_CONTENT / Math.max(bounds.w, bounds.h);
	const dx = (ICON_BOX - bounds.w * scale) / 2 - bounds.x * scale;
	const dy = (ICON_BOX - bounds.h * scale) / 2 - bounds.y * scale;
	g.setAttribute("transform", `translate(${round(dx)} ${round(dy)}) scale(${round(scale)})`);

	// Lines get the weight of built-in icons: --icon-stroke per Lucide unit,
	// in this file's units. It stays live, so themes that change the icon
	// stroke reach vault icons too.
	const lucideUnit = ICON_BOX / LUCIDE_GRID / scale;
	const strokeWidth = `stroke-width: calc(var(--icon-stroke, 2px) * ${round(lucideUnit)})`;
	const rootStyle = g.getAttribute("style");
	g.setAttribute("style", rootStyle ? `${rootStyle}; ${strokeWidth}` : strokeWidth);
	return g;
}

/**
 * The shapes' bounding box in file units, without strokes. getBBox() needs
 * the element in a rendered document, so a hidden copy is measured there.
 * Null when nothing has an area, such as a file of only <defs>.
 */
function shapeBounds(g: SVGGElement): { x: number; y: number; w: number; h: number } | null {
	const doc = activeDocument;
	const svg = doc.createElementNS(SVG_NS, "svg");
	svg.addClass("mr-svg-measure");
	const probe = doc.importNode(g, true);
	svg.appendChild(probe);
	doc.body.appendChild(svg);
	try {
		const b = probe.getBBox();
		return b.width > 0 || b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null;
	} finally {
		svg.remove();
	}
}

function round(n: number): number {
	return Math.round(n * 1e4) / 1e4;
}

/**
 * An id prefix for the file at `path`: `mr-` and a short hash, since paths
 * can hold characters ids can't.
 */
export function idPrefixFor(path: string): string {
	let hash = 5381;
	for (let i = 0; i < path.length; i++) hash = ((hash << 5) + hash + path.charCodeAt(i)) | 0;
	return `mr-${(hash >>> 0).toString(36)}`;
}
