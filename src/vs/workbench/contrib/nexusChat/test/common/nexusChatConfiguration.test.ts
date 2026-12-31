/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AgentHostShellToolInitScriptEnabledSettingId } from '../../../../../platform/agentHost/common/copilotCliConfig.js';
import { ChatAIDisabledSettingId } from '../../../../../platform/chat/common/chatSettings.js';
import { Extensions as ConfigurationExtensions, IConfigurationNode, IConfigurationRegistry } from '../../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { PromptsConfig } from '../../../chat/common/promptSyntax/config/config.js';
import { ChatConfiguration } from '../../../chat/common/constants.js';
import { NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE } from '../../common/nexusChatConfiguration.js';

suite('NexusChatConfiguration', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const registry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);

	test('turns off the GitHub sign-in buttons and onboarding and leaves AI features on, credited to NexusIDE', () => {
		const overrides = registry.getConfigurationDefaultsOverrides();
		const describe = (id: string) => {
			const override = overrides.get(id);
			return override ? { value: override.value, source: override.source } : undefined;
		};
		assert.deepStrictEqual({
			titleBarSignIn: describe(ChatConfiguration.TitleBarSignInEnabled),
			welcomePageSignIn: describe(ChatConfiguration.WelcomePageSignInEnabled),
			statusBarEntry: describe(ChatConfiguration.StatusBarEntryEnabled),
			setupFromAccounts: describe(ChatConfiguration.SetupFromAccountsEnabled),
			welcomePageCopilotSetup: describe(ChatConfiguration.WelcomePageCopilotSetupEnabled),
			onboarding: describe('workbench.welcomePage.experimentalOnboarding'),
			disableAIFeatures: describe(ChatAIDisabledSettingId),
			shellInitScript: describe(AgentHostShellToolInitScriptEnabledSettingId),
			colorTheme: describe('workbench.colorTheme'),
			preferredDarkTheme: describe('workbench.preferredDarkColorTheme'),
			secondarySideBar: describe('workbench.secondarySideBar.defaultVisibility'),
			activityBarCompact: describe('workbench.activityBar.compact'),
			secondarySideBarLabels: describe('workbench.secondarySideBar.showLabels'),
			layoutControl: describe('workbench.layoutControl.enabled'),
			editorTabHeight: describe('window.density.editorTabHeight'),
			layoutDensity: describe('window.density.layout'),
		}, {
			titleBarSignIn: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			welcomePageSignIn: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			statusBarEntry: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			setupFromAccounts: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			welcomePageCopilotSetup: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			onboarding: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			disableAIFeatures: undefined,
			shellInitScript: { value: true, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			colorTheme: { value: 'Nexus Dark', source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			preferredDarkTheme: { value: 'Nexus Dark', source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			secondarySideBar: { value: 'visible', source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			activityBarCompact: { value: true, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			secondarySideBarLabels: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			layoutControl: { value: false, source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			editorTabHeight: { value: 'compact', source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
			layoutDensity: { value: 'compact', source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE },
		});
	});

	test('the default still applies when the setting is registered after NexusIDE loads', () => {
		// Upstream registers the setting with default true in chat.shared.contribution.ts,
		// which can load after the NexusIDE module. Register a stand-in the same way.
		const node: IConfigurationNode = {
			id: 'nexusChatConfigurationTest',
			properties: { [ChatConfiguration.TitleBarSignInEnabled]: { type: 'boolean', default: true } },
		};
		const alreadyRegistered = registry.getConfigurationProperties()[ChatConfiguration.TitleBarSignInEnabled] !== undefined;
		if (!alreadyRegistered) {
			registry.registerConfiguration(node);
		}
		try {
			assert.strictEqual(registry.getConfigurationProperties()[ChatConfiguration.TitleBarSignInEnabled].default, false);
		} finally {
			if (!alreadyRegistered) {
				registry.deregisterConfigurations([node]);
			}
		}
	});

	test('nested AGENTS.md is on by default for Cursor parity', () => {
		// Schema default lives in chat.shared.contribution.ts (disallowConfigurationDefault).
		const id = PromptsConfig.USE_NESTED_AGENT_MD;
		const existing = registry.getConfigurationProperties()[id];
		if (existing) {
			assert.strictEqual(existing.default, true);
			return;
		}
		const node: IConfigurationNode = {
			id: 'nexusNestedAgentsMdDefaultTest',
			properties: { [id]: { type: 'boolean', default: true, disallowConfigurationDefault: true } },
		};
		registry.registerConfiguration(node);
		try {
			assert.strictEqual(registry.getConfigurationProperties()[id].default, true);
		} finally {
			registry.deregisterConfigurations([node]);
		}
	});
});
