# Upgrade test cases: marker colors

Use this checklist before releasing any change to how marker colors are stored, read, or reset. The goal is that settings from an older version look the same after the update and are never rewritten without an edit.

## How settings are stored

A custom marker stores its colors in `color`, plus `badgeBg` and, since 0.6, `badgeBgDark`:

- `{ "kind": "single", "value": { "fg"?, "bg"? } }` means the same colors in light and dark mode.
- `{ "kind": "split", "light": { ... }, "dark": { ... } }` means separate colors. An unset dark slot uses the light one (`src/theme/cssVars.ts`).
- An unset `bg` is the automatic band, computed per mode from the icon color. An unset `fg` follows the theme's text color.
- An unset `badgeBgDark` uses `badgeBg`.

Up to 0.5, the settings screen saved every custom marker as `single`. A `split` custom marker existed only after a hand edit of `data.json`, and 0.5 kept it on save. 0.6 saves `single` until a dark color is picked, and goes back to `single` once no dark color is left.

Priority markers (`!`, `!!`, `!!!`) are replaced by the built-in defaults on every load, so they hold no user colors and need no cases here.

Settings are written only by `updateSettings` in `src/main.ts`, which runs on an edit or on **Reset settings to defaults**. Loading never writes. A marker from 0.6 edited in light mode only has the same shape as one from 0.5, and there is no version field to tell them apart. Any change to how `single` renders in dark mode therefore changes markers from before 0.6.

## Cases

Paste each `color` (and badge fields) into a custom marker in `data.json` of a test vault, then run the checks below. The colors are examples.

| Case | Stored | Comes from | Light mode | Dark mode |
|---|---|---|---|---|
| U1 | `single { fg: "#5833db" }` | 0.5, 0.6 light edit | icon, automatic band | icon, automatic band |
| U2 | `single { fg: "#5833db", bg: "#e2dbff" }` | 0.5, 0.6 light edit | band `#e2dbff` | band `#e2dbff` |
| U3 | U1 + `badgeBg: "#ffe08a"` | 0.5, 0.6 light edit | badge `#ffe08a` | badge `#ffe08a` |
| U4 | U2 + `badgeBg: "#ffe08a"` | 0.5, 0.6 light edit | band and badge | same as light |
| U5 | `single {}` | 0.5, 0.6 | theme text icon, grey band | theme text icon, grey band |
| U6 | `split { light: { fg, bg }, dark: { fg, bg } }` | hand edit before 0.6 | light values | dark values |
| N1 | `split { light: { fg: "#5833db" }, dark: { fg: "#a58bff" } }` | 0.6 | light values | icon `#a58bff`, automatic band from it |
| N2 | `split { light: { fg: "#5833db" }, dark: { bg: "#4a3f8a" } }` | 0.6 | light values | light icon, band `#4a3f8a` |
| N3 | U1 + `badgeBgDark: "#3d3566"` | 0.6, badge picked in dark only | no badge | badge `#3d3566` |
| N4 | N2 with dark `fg` + `badgeBgDark` | 0.6 | light values | its dark values |

## Checks per case

1. **Load.** Reload the plugin without editing. Both modes look as in the table, in Live Preview, Reading view, and the settings badge. `data.json` is unchanged.
2. **Edit in light mode.** Change one light color. Only that light field changes in `data.json`; every dark field stays.
3. **Edit in dark mode.** Change one dark color. Only the dark field changes. A `single` marker becomes `split` with the light values kept.
4. **Reset in light mode.** The button shows only while light has its own `bg` or `badgeBg` (U2, U3, U4, U6). It clears those two. The icon color and all dark fields stay.
5. **Reset in dark mode.** The button shows only while dark has its own band or badge (U6, N2, N3, N4). It clears the dark band and `badgeBgDark`, which then fall back to the light ones. The icon color stays. A marker left without dark colors goes back to `single` (N2, N3).

Downgrades aren't covered: the community plugin store only installs the latest release.
