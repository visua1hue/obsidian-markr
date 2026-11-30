# Markr

![Markr preview](.github/assets/preview.png)

Trigger-based list and task markers for [Obsidian](https://obsidian.md) — character or icon badges and line tints in Live Preview and Reading View. Inspired by [List Callouts](https://github.com/mgmeyers/obsidian-list-callouts) by mgmeyers.

**Why does this plugin exist?**

Not everything on a list deserves equal weight — I needed a real sense of priority. That's closer to the Eisenhower Matrix, for prioritizing my own day-to-day workflow.

## Features

![Custom marker settings in Light Mode](.github/assets/preview-settings-lightmode.png)

![Custom marker settings in Dark Mode](.github/assets/preview-settings-darkmode.png)

![Icon picker with vault SVGs and built-in icons](.github/assets/preview-icon-picker.png)

Every marker is fully configurable — pick the trigger, label, any built-in Lucide icon or an SVG from your vault, line color, and badge color independently.

- **Priority markers built in**: zero setup, toggle on/off anytime
- **Any trigger**: a trigger of up to 32 characters on any list item becomes a colored badge with line tint. Add as many markers as you like.
- **Automatic colors**: the line tint is a soft shade of the icon color, and new markers use your theme's text color until you pick one. Turn off **Automatic background tint** for a neutral grey instead.
- **Custom icons** (Desktop Only): pick any SVG file from your vault in the icon picker. Icons take the marker's color and follow edits and renames, with scripts and links stripped. On mobile they show when the files sync.
- **Light and Dark Mode colors**: settings edit the colors of the mode Obsidian is in. Colors you pick in Dark Mode only apply there. Until you pick some, Dark Mode uses your Light Mode colors. The reset button next to the colors removes the line and badge color you picked. The icon color stays. In Dark Mode, line and badge go back to your Light Mode colors.
- **Autocomplete** (off by default): type `;` right after a list bullet and pick a marker by name, so you don't have to remember triggers. Keep typing to filter. Turn it on with **Autocomplete while typing**, and change the `;` with **Autocomplete key**.
- **Command palette**: apply, remove, and cycle markers without touching the trigger text, or open the settings
- **Hotkeys**: assign a shortcut to any custom marker from its settings row
- **Theme-safe**: no hardcoded colors, works with any theme

## Install

**Official Store:**

1. Open **Settings → Community plugins → Browse**
2. Search for **Markr** and install

**Manual:**

1. Download `main.js`, `styles.css`, and `manifest.json` from the [latest release](https://github.com/visua1hue/obsidian-markr/releases/latest)
2. Copy the files to `<vault>/.obsidian/plugins/markr/`
3. Enable Markr in **Settings → Community plugins**

## License

[MIT](LICENSE)
