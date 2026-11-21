/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NexusIDE contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IStatusbarEntry, IStatusbarEntryAccessor, IStatusbarEntryLocation, IStatusbarService, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';
import { INexusAgentsDocumentService } from './nexusAgentsDocumentService.js';
import { InNexusAgentsWindowContext } from './nexusAgentsEditor.js';

export const NEXUS_SIGN_IN_COMMAND_ID = 'nexusChat.signIn';
const ACCOUNT_ENTRY_ID = 'nexus.account';
const SETTINGS_ENTRY_ID = 'nexus.settings';

/** The IDE window's bottom-left account and settings entries. The Agents window uses its own footer. */
export function nexusAccountStatusEntries(signedIn: boolean, inAgentsWindow: boolean): { readonly account?: IStatusbarEntry; readonly settings?: IStatusbarEntry } {
	if (inAgentsWindow) {
		return {};
	}
	const accountLabel = signedIn
		? localize('nexusAgents.signedIn', "Signed in")
		: localize('nexusAgents.signIn', "Sign In");
	const settingsLabel = localize('nexusAgents.settings', "Settings");
	return {
		account: {
			name: localize('nexusAgents.account', "Account"),
			text: `$(account) ${accountLabel}`,
			ariaLabel: accountLabel,
			...(signedIn ? {} : { command: NEXUS_SIGN_IN_COMMAND_ID }),
		},
		settings: {
			name: settingsLabel,
			text: '$(settings-gear)',
			ariaLabel: settingsLabel,
			tooltip: settingsLabel,
			command: 'workbench.action.openSettings',
		},
	};
}

registerAction2(class NexusSignInAction extends Action2 {
	constructor() {
		super({
			id: NEXUS_SIGN_IN_COMMAND_ID,
			title: localize2('nexusAgents.signInAction', "Sign In"),
			category: localize2('nexusChat.category', "NexusIDE"),
			f1: true,
		});
	}

	run(accessor: ServicesAccessor): void {
		const result = accessor.get(INexusAgentsDocumentService).signIn();
		if (!result.ok) {
			accessor.get(INotificationService).warn(result.error);
		}
	}
});

/** Shows Sign In and Settings at the bottom-left of every window except the Agents window. */
export class NexusAccountStatusContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.nexusAccountStatus';

	private accountEntry: IStatusbarEntryAccessor | undefined;
	private settingsEntry: IStatusbarEntryAccessor | undefined;

	constructor(
		@IStatusbarService private readonly statusbarService: IStatusbarService,
		@INexusAgentsDocumentService private readonly documents: INexusAgentsDocumentService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
	) {
		super();
		this._register(documents.onDidChange(() => this.render()));
		this._register(contextKeyService.onDidChangeContext(event => {
			if (event.affectsSome(new Set([InNexusAgentsWindowContext.key]))) {
				this.render();
			}
		}));
		this.render();
	}

	private render(): void {
		const inAgentsWindow = this.contextKeyService.getContextKeyValue<boolean>(InNexusAgentsWindowContext.key) === true;
		const entries = nexusAccountStatusEntries(this.documents.snapshot.signedIn, inAgentsWindow);
		this.accountEntry = this.sync(this.accountEntry, ACCOUNT_ENTRY_ID, entries.account, StatusbarAlignment.LEFT, Number.POSITIVE_INFINITY);
		this.settingsEntry = this.sync(this.settingsEntry, SETTINGS_ENTRY_ID, entries.settings, StatusbarAlignment.LEFT, {
			location: { id: ACCOUNT_ENTRY_ID, priority: Number.POSITIVE_INFINITY },
			alignment: StatusbarAlignment.RIGHT,
			compact: true,
		});
	}

	private sync(current: IStatusbarEntryAccessor | undefined, id: string, entry: IStatusbarEntry | undefined, alignment: StatusbarAlignment, priority: number | IStatusbarEntryLocation): IStatusbarEntryAccessor | undefined {
		if (!entry) {
			current?.dispose();
			return undefined;
		}
		if (!current) {
			return this.statusbarService.addEntry(entry, id, alignment, priority);
		}
		current.update(entry);
		return current;
	}

	override dispose(): void {
		this.accountEntry?.dispose();
		this.settingsEntry?.dispose();
		this.accountEntry = undefined;
		this.settingsEntry = undefined;
		super.dispose();
	}
}

registerWorkbenchContribution2(NexusAccountStatusContribution.ID, NexusAccountStatusContribution, WorkbenchPhase.AfterRestored);
