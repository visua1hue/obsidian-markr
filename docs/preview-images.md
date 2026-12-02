# Preview images

How the images in `.github/assets` are made, so a re-render matches the existing ones. They are real Obsidian output from the Dev-Local vault, taken through the Obsidian CLI (`obsidian eval`, `obsidian dev:cdp`). They are not mockups.

## Re-render

```bash
scripts/preview-images/render.sh            # all three images
scripts/preview-images/render.sh settings   # the two settings images
scripts/preview-images/render.sh hero       # the hero
```

It writes into `.github/assets` and puts Obsidian back as it was, also when a step fails. It needs:

- Obsidian running with Dev-Local open, the window visible, and Markr built and loaded.
- The Obsidian CLI (`obsidian`), `python3` and `sips`, which comes with macOS.
- Inter Variable and JetBrains Mono installed.

`render.sh` does the steps below. `capture-preview.js` holds the values, so change a value there, not only here.

## Setup

Apply these only for the render, in memory, and put everything back afterwards.

- **Fonts:** Inter Variable for text and interface, JetBrains Mono for code. Set them as CSS overrides on `<body>`, which changes nothing in `appearance.json`:
  ```js
  document.body.style.setProperty('--font-text-override', '"Inter Variable"');
  document.body.style.setProperty('--font-interface-override', '"Inter Variable"');
  document.body.style.setProperty('--font-monospace-override', '"JetBrains Mono"');
  ```
  Remove the three properties afterwards. Images always use Inter Variable, whatever the vault's own font setting is. In Dev-Local that setting is Recursive Sans Linear Static, a personal pick that doesn't belong in the images.
- **Theme:** the default theme. Light Mode is `app.changeTheme('moonstone')`, Dark Mode is `app.changeTheme('obsidian')`. Switch back to the mode you started in.
- **Snippets:** the hero uses the `shard-fragments` snippet from Dev-Local, which lines up bullets and task checkboxes. Inject its CSS as a `<style>` for the render rather than turning it on in the settings. It isn't in this repo, so the hero can only be reproduced exactly in Dev-Local. The settings images need no snippet.
- **Settings:** if a render needs autocomplete on, set it on `app.plugins.plugins.markr.settings` in memory and restore the saved object afterwards. Never call `updateSettings`, which writes `data.json`.

## Capturing

`Page.captureScreenshot` takes its clip in the window's own units, which differ from CSS pixels when Obsidian's interface zoom isn't 100%. Multiply the CSS rect by `cssVisualViewport.zoom` from `Page.getLayoutMetrics`. With `scale: 1` the PNG comes out at about 2.2× the CSS size on a Retina display.

## Settings images

`preview-settings-lightmode.png` and `preview-settings-darkmode.png`: the "Personalize Markers" group with the vault's markers. Set `#markr-settings` to `max-width: 600px` for the render, which narrows the label fields. Capture from 16px above the heading to 16px below the last row, once per mode, and leave the pointer outside the window so no row shows a hover state.

## Hero image

`preview.png`: header "Type a trigger, or `;` and select", then the same list twice, before and after picking a marker from autocomplete.

1. Create `markr-readme-demo.md` and open it in Live Preview:
   ```
   - / Actively maintained, open an issue anytime
   - r Continuously improved, workflow first
   - [ ] !! Update Markr for the newest features
   - [ ] 
   ```
2. Turn autocomplete on in memory, put the cursor at the end of line 4, and type `;ur` with `Input.insertText`. Programmatic edits don't open the popup.
3. Build an overlay `div` on `<body>` with a clone of each line. Wrap them in shallow clones of the editor's ancestors, from `.markdown-source-view` down to `.cm-content`, so Obsidian's and Markr's CSS apply.
   - Left column: lines 1, 2 and 4 plus a clone of `.suggestion-container.mr-suggest`, at the same offset from the line as the real popup.
   - Right column: lines 1, 2 and 3.
   - Remove `cm-active` from the typed line's clone.
   - Add a 1.5px caret after `;ur`.
4. Layout, in CSS pixels:
   - Overlay 900px wide with 32px padding and `--background-primary`. Two equal columns with an 84px column between them.
   - Header: `--font-interface`, 26px, weight 700, line height 1.25, 18px above the list. Its left edge sits on the first line's bullet.
   - The `;` in the header is set like inline code: `--font-monospace` at 0.82em, weight 500, `--code-background`, `--code-normal`, padding 0.06em 0.2em, `--code-radius`.
   - Between the columns, on the row of the changing line: `⋯` in `--font-interface`, 29px, weight 350, `--text-faint` at 50% opacity, moved down 1px to sit at the line's height.
   - The bottom ends 10px below the popup. The popup's shadow fades out in that space.
   - Result: 1970×596 px. The settings images come out at 1246×952 px.
5. Capture the overlay, then remove it, delete the note and restore the settings.
