// No tsconfig includes this file, and an editor's fallback project may not
// load @types/node on its own.
/// <reference types="node" />
import tseslint from 'typescript-eslint';
import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";
import { globalIgnores } from "eslint/config";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

// `npm run lint:scanner` types src/ from tsconfig.scanner.json, without
// @types/node, the way Obsidian's community plugin scanner sees it.
const scanner = process.env.MARKR_LINT_SCANNER === "1";

export default tseslint.config(
	{
		languageOptions: {
			globals: {
				...globals.browser,
				createEl: "readonly",
				createDiv: "readonly",
				createSpan: "readonly",
				createSvg: "readonly",
				createFragment: "readonly",
			},
			parserOptions: scanner
				? {
						project: "./tsconfig.scanner.json",
						tsconfigRootDir: root,
					}
				: {
						projectService: {
							allowDefaultProject: [
								'eslint.config.js',
								'manifest.json'
							]
						},
						tsconfigRootDir: root,
						extraFileExtensions: ['.json']
					},
		},
	},
	...obsidianmd.configs.recommended,
	globalIgnores([
		"node_modules",
		"dist",
		"esbuild.config.mjs",
		"eslint.config.js",
		"eslint.config.mts",
		"version-bump.mjs",
		"versions.json",
		"main.js",
		// Dev tooling that runs inside the Obsidian window, not plugin code.
		"scripts",
	]),
);
