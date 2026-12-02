import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { builtinModules } from 'node:module';

export default tseslint.config(
	{ ignores: ['node_modules', 'dist', 'spikes', 'scripts', 'docs', '*.config.*', 'tests/fixtures/*.mjs', 'src/embed/clipstral-runtime/*.mjs'] },
	js.configs.recommended,
	...tseslint.configs.strictTypeChecked,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.worker },
			parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
		},
		plugins: { obsidianmd },
		rules: {
			// The core runs in browsers, workers and mobile WebViews: no Node built-ins.
			'no-restricted-imports': [
				'error',
				{ paths: builtinModules.flatMap((m) => [m, `node:${m}`]), patterns: ['node:*'] },
			],
			// Regex lookbehind is unsupported before iOS 16.4.
			'obsidianmd/regex-lookbehind': 'error',
			'no-restricted-syntax': [
				'error',
				{ selector: "MemberExpression[property.name='innerHTML']", message: 'Build DOM nodes instead of innerHTML.' },
				{ selector: "MemberExpression[property.name='outerHTML']", message: 'Build DOM nodes instead of outerHTML.' },
				{ selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: 'Build DOM nodes instead.' },
				{ selector: "CallExpression[callee.name='eval']", message: 'eval is forbidden (CSP).' },
				{ selector: "NewExpression[callee.name='Function']", message: 'new Function is forbidden (CSP).' },
			],
			'@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
			// noUncheckedIndexedAccess is on; numeric kernels index typed arrays within bounds
			// guaranteed by construction (and tested), where `!` is the honest annotation.
			'@typescript-eslint/no-non-null-assertion': 'off',
		},
	},
	{
		files: ['tests/**/*.ts'],
		rules: {
			'@typescript-eslint/no-non-null-assertion': 'off',
			'no-restricted-imports': 'off',
			// Test doubles implement async interfaces without awaiting anything.
			'@typescript-eslint/require-await': 'off',
		},
	},
);
