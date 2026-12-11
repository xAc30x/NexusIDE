/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { readFileSync } from 'fs';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ThemeSettingDefaults } from '../../../../services/themes/common/workbenchThemeService.js';

suite('NexusDarkTheme', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('is the product dark default and ships Cursor-shaped chrome accents', () => {
		assert.strictEqual(ThemeSettingDefaults.COLOR_THEME_DARK, 'Nexus Dark');

		const themePath = join(process.cwd(), 'extensions/theme-defaults/themes/nexus_dark.json');
		const theme = JSON.parse(readFileSync(themePath, 'utf8')) as { name: string; colors: Record<string, string> };
		assert.strictEqual(theme.name, 'Nexus Dark');
		assert.strictEqual(theme.colors['activityBar.activeBorder'], '#4D9FFF');
		assert.strictEqual(theme.colors['sideBar.background'], '#141414');
		assert.strictEqual(theme.colors['editor.background'], '#1A1A1A');
		assert.ok(!Object.values(theme.colors).includes('#0078D4'), 'Microsoft accent must not remain in Nexus Dark');
	});
});
