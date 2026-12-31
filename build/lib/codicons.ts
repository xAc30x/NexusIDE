/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

const repoRoot = path.dirname(path.dirname(import.meta.dirname));

/** Location of the codicon font shipped by the `@vscode/codicons` package, relative to the repository root. */
export const codiconSourcePath = path.join('node_modules', '@vscode', 'codicons', 'dist', 'codicon.ttf');

/**
 * Location of the codicon font inside `src/`, relative to the repository root. The file is git-ignored;
 * builds copy it here so that the regular `src` → `out` resource copy puts it next to `codicon.css`.
 */
export const codiconDestinationPath = path.join('src', 'vs', 'base', 'browser', 'ui', 'codicons', 'codicon', 'codicon.ttf');

/**
 * Copies `codicon.ttf` from `node_modules/@vscode/codicons` into `src/`.
 * Throws when the font is missing (dependencies not installed) or cannot be copied.
 */
export function copyCodicons(root: string = repoRoot): void {
	const source = path.join(root, codiconSourcePath);
	const destination = path.join(root, codiconDestinationPath);
	if (!fs.existsSync(source)) {
		throw new Error(`codicon.ttf not found at '${source}'. Please run 'pnpm install' to install dependencies.`);
	}
	fs.mkdirSync(path.dirname(destination), { recursive: true });
	fs.copyFileSync(source, destination);
}
