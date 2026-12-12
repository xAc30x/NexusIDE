/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Cursor project-rule apply modes (Settings → Rules type picker).
 * Maps onto `.mdc` frontmatter `alwaysApply` / `globs` / `description`.
 */
export type CursorRuleApplyMode = 'always' | 'auto' | 'agent' | 'manual';

export function getCursorRuleApplyMode(pattern: string | undefined, description: string | undefined): CursorRuleApplyMode {
	if (pattern === '**') {
		return 'always';
	}
	if (pattern !== undefined) {
		return 'auto';
	}
	if (description?.trim()) {
		return 'agent';
	}
	return 'manual';
}

/** Cursor Settings → Rules type picker labels. */
export function getCursorRuleApplyModeLabel(mode: CursorRuleApplyMode): string {
	switch (mode) {
		case 'always':
			return 'Always Apply';
		case 'auto':
			return 'Auto Attached';
		case 'agent':
			return 'Agent Requested';
		case 'manual':
			return 'Manual';
	}
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

/**
 * Rewrites Cursor rule frontmatter for the selected apply mode.
 * `auto` uses `globs`; `agent` uses `description` (Cursor Agent Requested);
 * `manual` clears description so it is not classified as Agent Requested.
 */
export function applyCursorRuleModeToContent(
	content: string,
	mode: CursorRuleApplyMode,
	options?: { readonly globs?: string; readonly description?: string },
): string {
	const match = FRONTMATTER_RE.exec(content);
	if (!match) {
		const body = content.replace(/^\uFEFF/, '');
		const fm = buildFrontmatterBlock({}, mode, options?.globs, options?.description);
		return `---\n${fm}---\n${body.startsWith('\n') ? body.slice(1) : body}`;
	}

	const existing = parseSimpleYamlMap(match[1]);
	const fm = buildFrontmatterBlock(
		existing,
		mode,
		options?.globs ?? existing['globs'],
		options?.description ?? existing['description'],
	);
	return content.slice(0, match.index) + `---\n${fm}---` + content.slice(match.index + match[0].length);
}

function buildFrontmatterBlock(
	existing: Record<string, string>,
	mode: CursorRuleApplyMode,
	globsValue: string | undefined,
	descriptionValue: string | undefined,
): string {
	const next: Record<string, string> = { ...existing };
	delete next['alwaysApply'];
	delete next['globs'];
	delete next['applyTo'];

	switch (mode) {
		case 'always':
			next['alwaysApply'] = 'true';
			break;
		case 'auto': {
			const globs = (globsValue?.trim() || '**/*');
			next['globs'] = needsYamlQuotes(globs) ? JSON.stringify(globs) : globs;
			break;
		}
		case 'agent': {
			const description = (descriptionValue?.trim() || 'Agent-requested rule');
			next['description'] = needsYamlQuotes(description) ? JSON.stringify(description) : description;
			break;
		}
		case 'manual':
			// Mention-only: clear description so getCursorRuleApplyMode stays Manual.
			delete next['description'];
			break;
	}

	// Stable key order: description, alwaysApply, globs, then remaining
	const preferred = ['description', 'alwaysApply', 'globs'];
	const lines: string[] = [];
	const seen = new Set<string>();
	for (const key of preferred) {
		if (key in next) {
			lines.push(`${key}: ${next[key]}`);
			seen.add(key);
		}
	}
	for (const [key, value] of Object.entries(next)) {
		if (!seen.has(key)) {
			lines.push(`${key}: ${value}`);
		}
	}
	return lines.length ? `${lines.join('\n')}\n` : '';
}

function parseSimpleYamlMap(block: string): Record<string, string> {
	const result: Record<string, string> = {};
	for (const rawLine of block.split(/\r?\n/)) {
		const line = rawLine.trimEnd();
		if (!line.trim() || line.trimStart().startsWith('#')) {
			continue;
		}
		const idx = line.indexOf(':');
		if (idx <= 0) {
			continue;
		}
		const key = line.slice(0, idx).trim();
		const value = line.slice(idx + 1).trim();
		if (key) {
			result[key] = value;
		}
	}
	return result;
}

function needsYamlQuotes(value: string): boolean {
	return /[:#{}[\],&*?|>!%@`]/.test(value) || value.includes(' ') || value.startsWith('*');
}
