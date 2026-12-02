#!/usr/bin/env bash
# Re-renders the README images into .github/assets from the running Obsidian
# app (Dev-Local, Markr loaded, window visible). See docs/preview-images.md.
#
#   scripts/preview-images/render.sh            all three images
#   scripts/preview-images/render.sh settings   only the settings images
#   scripts/preview-images/render.sh hero       only the hero
set -euo pipefail

cd "$(dirname "$0")/../.."
OUT=.github/assets
CAPTURE_JS="$(cat scripts/preview-images/capture-preview.js)"
WHAT="${1:-all}"

# The Obsidian CLI reads stdin, so every call gets </dev/null, or it would
# swallow input meant for this script.
# One function scope per call: obsidian eval shares the window's global
# scope, so top-level consts would clash on the second call.
ob() { obsidian eval code="(async()=>{ $CAPTURE_JS
return await ($1); })()" </dev/null | sed 's/^=> //'; }
cdp() { obsidian dev:cdp method="$1" params="${2:-{\}}" </dev/null; }

# Captures a CSS-pixel rect. Screenshot clips use the window's own units,
# which differ from CSS pixels by Obsidian's interface zoom.
capture() {
	local rect="$1" out="$2" zoom params
	cdp Input.dispatchMouseEvent '{"type":"mouseMoved","x":1,"y":1}' >/dev/null
	zoom=$(cdp Page.getLayoutMetrics | python3 -c 'import json,sys; print(json.load(sys.stdin)["cssVisualViewport"]["zoom"])')
	params=$(python3 -c 'import json,sys; r=json.loads(sys.argv[1]); z=float(sys.argv[2]); c={k:round(r[k]*z,2) for k in ("x","y","width","height")}; c["scale"]=1; print(json.dumps({"format":"png","clip":c,"captureBeyondViewport":False}))' "$rect" "$zoom")
	cdp Page.captureScreenshot "$params" | python3 -c 'import json,sys,base64; open(sys.argv[1],"wb").write(base64.b64decode(json.load(sys.stdin)["data"]))' "$out"
	echo "wrote $out ($(sips -g pixelWidth -g pixelHeight "$out" | awk '/pixel/{print $2}' | paste -sd x -))"
}

trap 'ob "__mrTeardown()" >/dev/null || true' EXIT
ob "__mrSetup()"

if [[ "$WHAT" == all || "$WHAT" == settings ]]; then
	for mode in light dark; do
		ob "__mrMode('$mode')" >/dev/null
		capture "$(ob "__mrSettingsRect(600)")" "$OUT/preview-settings-${mode}mode.png"
	done
	ob "__mrCloseSettings()" >/dev/null
fi

if [[ "$WHAT" == all || "$WHAT" == hero ]]; then
	ob "__mrMode('light')" >/dev/null
	ob "__mrHeroNote()"
	# Programmatic edits don't open the autocomplete popup; typed input does.
	for ch in ";" "u" "r"; do
		cdp Input.insertText "{\"text\":\"$ch\"}" >/dev/null
		sleep 0.25
	done
	capture "$(ob "__mrHero()")" "$OUT/preview.png"
fi
