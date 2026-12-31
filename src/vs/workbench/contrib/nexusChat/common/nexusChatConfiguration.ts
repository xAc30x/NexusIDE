/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See LICENSE.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AgentHostShellToolInitScriptEnabledSettingId } from '../../../../platform/agentHost/common/copilotCliConfig.js';
import { Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { ChatConfiguration } from '../../chat/common/constants.js';

/**
 * Default setting values that NexusIDE changes from upstream Code-OSS.
 *
 * The GitHub sign-in buttons in the title bar and on the Welcome page are turned off, so a
 * user who is signed out of GitHub is not asked to sign in to Copilot; the Welcome page
 * offers the Agents window instead. The first-run onboarding, which opens on a GitHub Copilot
 * sign-in step, is turned off too, so a new user lands on the Welcome page.
 * Copilot chrome that would otherwise nag for GitHub (status bar entry, Accounts menu
 * "Sign in to use GitHub Copilot...", walkthrough Copilot step) is off by default via
 * narrow settings — never `chat.disableAIFeatures` / `Setup.hidden`, which also hide the
 * Agents window (docs/adr/0003-one-engine-upstream-windows.md).
 *
 * Shell tool init scripts are on by default so Agent Host shell commands see the same
 * profile PATH / Python env as the user's terminal (Cursor-shaped terminal tools).
 *
 * Nested `AGENTS.md` (`chat.useNestedAgentsMdFiles`) is turned on via the schema default in
 * `chat.shared.contribution.ts` (Cursor discovers nested AGENTS.md). That setting sets
 * `disallowConfigurationDefault`, so it cannot be listed here.
 */
export const NEXUS_CHAT_CONFIGURATION_DEFAULTS: Readonly<Record<string, unknown>> = {
	[ChatConfiguration.TitleBarSignInEnabled]: false,
	[ChatConfiguration.WelcomePageSignInEnabled]: false,
	[ChatConfiguration.StatusBarEntryEnabled]: false,
	[ChatConfiguration.SetupFromAccountsEnabled]: false,
	[ChatConfiguration.WelcomePageCopilotSetupEnabled]: false,
	'workbench.welcomePage.experimentalOnboarding': false,
	[AgentHostShellToolInitScriptEnabledSettingId]: true,
	// Cursor-shaped chrome: Nexus Dark theme, AI chat on the secondary side bar,
	// denser activity bar / icon-only secondary title, no title-bar layout
	// control, and compact tab / workbench density (Cursor-like tighter chrome).
	'workbench.colorTheme': 'Nexus Dark',
	'workbench.preferredDarkColorTheme': 'Nexus Dark',
	'workbench.secondarySideBar.defaultVisibility': 'visible',
	'workbench.activityBar.compact': true,
	'workbench.secondarySideBar.showLabels': false,
	'workbench.layoutControl.enabled': false,
	'window.density.editorTabHeight': 'compact',
	'window.density.layout': 'compact',
};

export const NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE = 'NexusIDE';

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations([{
	overrides: { ...NEXUS_CHAT_CONFIGURATION_DEFAULTS },
	source: NEXUS_CHAT_CONFIGURATION_DEFAULTS_SOURCE,
}]);
