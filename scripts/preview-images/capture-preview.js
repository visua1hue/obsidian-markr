// Runs inside the Obsidian window through `obsidian eval`. render.sh prepends
// this file to every call, so each function is defined again before use. It
// only touches memory and the DOM, except for the demo note, which teardown()
// deletes. See docs/preview-images.md for what each value is for.

const MR_NOTE = "markr-readme-demo.md";
const MR_SNIPPET = "shard-fragments";
const MR_FONTS = {
	"--font-text-override": '"Inter Variable"',
	"--font-interface-override": '"Inter Variable"',
	"--font-monospace-override": '"JetBrains Mono"',
};
const MR_HERO = {
	width: 900,
	pad: 32,
	gapColumn: 84,
	headerSize: 26,
	headerGap: 18,
	bottom: 10,
	code:
		"font-family:var(--font-monospace);font-size:.82em;font-weight:500;" +
		"background:var(--code-background);color:var(--code-normal);" +
		"padding:.06em .2em;border-radius:var(--code-radius,4px)",
	divider:
		"font-family:var(--font-interface);font-size:29px;font-weight:350;" +
		"color:var(--text-faint);opacity:.5;position:relative;top:1px",
	lines: [
		"- / Actively maintained, open an issue anytime",
		"- r Continuously improved, workflow first",
		"- [ ] !! Update Markr for the newest features",
		"- [ ] ",
	],
};

const mrState = () => (window.__mrPreview ??= {});

/** Fonts in memory, settings closed, the current mode remembered. */
window.__mrSetup = () => {
	const state = mrState();
	state.dark = document.body.hasClass("theme-dark");
	// Obsidian sets the vault's own font choice in these same properties.
	state.fonts ??= Object.fromEntries(
		Object.keys(MR_FONTS).map((name) => [name, document.body.style.getPropertyValue(name)]),
	);
	for (const [name, value] of Object.entries(MR_FONTS)) document.body.style.setProperty(name, value);
	app.setting.close();
	return "fonts set";
};

window.__mrMode = async (mode) => {
	app.changeTheme(mode === "dark" ? "obsidian" : "moonstone");
	await sleep(1200);
	return document.body.className.match(/theme-\w+/)[0];
};

/** Opens Markr's settings, narrows them, returns the capture rect in CSS px. */
window.__mrSettingsRect = async (maxWidth) => {
	app.setting.open();
	app.setting.openTabById("markr");
	await sleep(700);
	const tab = document.querySelector("#markr-settings");
	tab.style.maxWidth = maxWidth + "px";
	document.activeElement?.blur?.();
	await sleep(300);
	const group = tab.querySelector(".mr-markers-group");
	const list = tab.querySelector(".mr-markers-list");
	const scroller = tab.closest(".vertical-tab-content");
	scroller.scrollTop += group.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24;
	await sleep(300);
	const a = group.getBoundingClientRect();
	const b = list.getBoundingClientRect();
	const pad = 16;
	return JSON.stringify({
		x: Math.floor(a.x - pad),
		y: Math.floor(a.y - pad + 6),
		width: Math.ceil(a.width + 2 * pad),
		height: Math.ceil(b.bottom - a.y + 2 * pad - 6),
	});
};

window.__mrCloseSettings = () => {
	document.querySelector("#markr-settings")?.style.removeProperty("max-width");
	app.setting.close();
	return "closed";
};

/** Demo note open in Live Preview, autocomplete on in memory, cursor on the last line. */
window.__mrHeroNote = async () => {
	const state = mrState();
	const css = await app.vault.adapter
		.read(`${app.vault.configDir}/snippets/${MR_SNIPPET}.css`)
		.catch(() => null);
	if (css !== null && !document.getElementById("mr-preview-snippet")) {
		const style = document.createElement("style");
		style.id = "mr-preview-snippet";
		style.textContent = css;
		document.head.appendChild(style);
	}
	const text = MR_HERO.lines.join("\n") + "\n";
	const existing = app.vault.getAbstractFileByPath(MR_NOTE);
	const file = existing ?? (await app.vault.create(MR_NOTE, text));
	if (existing) await app.vault.modify(existing, text);
	const leaf = app.workspace.getLeaf("tab");
	await leaf.openFile(file, { state: { mode: "source", source: false } });
	await sleep(500);
	const plugin = app.plugins.plugins.markr;
	state.settings ??= plugin.settings;
	plugin.settings = {
		...plugin.settings,
		behavior: { ...plugin.settings.behavior, autocomplete: true },
	};
	state.leaf = leaf;
	const editor = leaf.view.editor;
	editor.focus();
	editor.setCursor({ line: 3, ch: 6 });
	await sleep(300);
	return css === null ? "note ready, snippet not found" : "note ready";
};

/** Builds the hero overlay from the real lines and popup, returns its rect. */
window.__mrHero = async () => {
	const o = MR_HERO;
	document.getElementById("mr-preview-hero")?.remove();
	const content = mrState().leaf.view.containerEl.querySelector(".cm-content");
	const lines = [...content.querySelectorAll(".cm-line")];
	const typed = lines[3];
	const live = document.querySelector(".suggestion-container.mr-suggest");
	if (!live) throw new Error("autocomplete popup is not open");
	const lineRect = typed.getBoundingClientRect();
	const popRect = live.getBoundingClientRect();
	const popOffset = { left: popRect.left - lineRect.left, top: popRect.top - lineRect.top };

	// Shallow copies of the editor's ancestors, so Obsidian's and Markr's CSS apply.
	const chain = [];
	for (let n = content; n && !n.classList?.contains("markdown-source-view"); n = n.parentElement) chain.unshift(n);
	chain.unshift(content.closest(".markdown-source-view"));
	const shell = (els) => {
		let root = null;
		let cur = null;
		for (const el of chain) {
			const c = el.cloneNode(false);
			c.removeAttribute("style");
			c.removeAttribute("contenteditable");
			if (!root) root = c;
			else cur.appendChild(c);
			cur = c;
		}
		root.style.cssText = "height:auto;width:100%;background:transparent;overflow:visible;";
		root.querySelectorAll("*").forEach((e) => {
			e.style.cssText = "height:auto;min-height:0;overflow:visible;padding:0;margin:0;width:100%;max-width:none;background:transparent;";
		});
		for (const l of els) cur.appendChild(l);
		return root;
	};

	const hero = document.createElement("div");
	hero.id = "mr-preview-hero";
	hero.style.cssText = `position:fixed;left:40px;top:40px;z-index:99999;width:${o.width}px;background:var(--background-primary);padding:${o.pad}px;box-sizing:border-box;`;
	const header = document.createElement("div");
	header.innerHTML = `Type a trigger, or <code style="${o.code}">;</code> and select`;
	header.style.cssText = `font-size:${o.headerSize}px;font-weight:700;line-height:1.25;color:var(--text-normal);margin:0 0 ${o.headerGap}px 0;font-family:var(--font-interface);`;
	hero.appendChild(header);

	const row = document.createElement("div");
	row.style.cssText = `display:grid;grid-template-columns:1fr ${o.gapColumn}px 1fr;align-items:start;`;
	const left = document.createElement("div");
	left.style.position = "relative";
	const typedClone = typed.cloneNode(true);
	typedClone.classList.remove("cm-active");
	const caret = document.createElement("span");
	caret.style.cssText = "display:inline-block;width:1.5px;height:1.15em;background:var(--text-normal);vertical-align:-0.2em;margin-left:1px";
	typedClone.appendChild(caret);
	left.appendChild(shell([lines[0].cloneNode(true), lines[1].cloneNode(true), typedClone]));
	const pop = live.cloneNode(true);
	left.appendChild(pop);
	const divider = document.createElement("div");
	divider.innerHTML = `<span style="${o.divider}">⋯</span>`;
	const right = document.createElement("div");
	right.appendChild(shell([lines[0].cloneNode(true), lines[1].cloneNode(true), lines[2].cloneNode(true)]));
	row.append(left, divider, right);
	hero.appendChild(row);
	const spacer = document.createElement("div");
	hero.appendChild(spacer);
	document.body.appendChild(hero);
	await sleep(80);

	const bullet = left.querySelector(".cm-line .list-bullet, .cm-line input");
	if (bullet) header.style.marginLeft = bullet.getBoundingClientRect().left - left.getBoundingClientRect().left + "px";
	const tr = typedClone.getBoundingClientRect();
	const lr = left.getBoundingClientRect();
	pop.style.cssText = `position:absolute;left:${popOffset.left}px;top:${tr.top - lr.top + popOffset.top}px;right:auto;bottom:auto;`;
	divider.style.cssText = `display:flex;justify-content:center;align-items:center;height:${tr.height}px;margin-top:${tr.top - lr.top}px;line-height:1;`;
	await sleep(50);
	spacer.style.height = Math.max(0, pop.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom + o.bottom) + "px";
	await sleep(80);
	const r = hero.getBoundingClientRect();
	return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height });
};

/** Puts everything back. Safe to run more than once. */
window.__mrTeardown = async () => {
	const state = mrState();
	document.getElementById("mr-preview-hero")?.remove();
	document.getElementById("mr-preview-snippet")?.remove();
	for (const name of Object.keys(MR_FONTS)) {
		const saved = state.fonts?.[name];
		if (saved) document.body.style.setProperty(name, saved);
		else document.body.style.removeProperty(name);
	}
	document.querySelector("#markr-settings")?.style.removeProperty("max-width");
	// Close the note's tabs first and let their pending save land: a save
	// that runs after the delete would create the note again.
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		if (leaf.view.file?.path !== MR_NOTE) continue;
		await leaf.view.save?.();
		leaf.detach();
	}
	await sleep(500);
	const file = app.vault.getAbstractFileByPath(MR_NOTE);
	if (file) await app.vault.delete(file);
	if (state.settings) app.plugins.plugins.markr.settings = state.settings;
	if (state.dark !== undefined) app.changeTheme(state.dark ? "obsidian" : "moonstone");
	delete window.__mrPreview;
	return "restored";
};
