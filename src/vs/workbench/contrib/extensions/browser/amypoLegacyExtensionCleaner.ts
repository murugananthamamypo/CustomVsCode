/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IExtensionManagementService } from '../../../../platform/extensionManagement/common/extensionManagement.js';
import { ExtensionType } from '../../../../platform/extensions/common/extensions.js';
import { ILogService } from '../../../../platform/log/common/log.js';

/**
 * Old Amypo extension IDs, replaced by AMYPO.amypo-question-latest and
 * AMYPO.amypo-browser-latest. Copies left over from earlier installs would
 * otherwise show up (and run) next to the new ones.
 */
const LEGACY_AMYPO_EXTENSION_IDS = [
	'amypo.amypo-question',
	'amypo.amypo-browser',
];

export class AmypoLegacyExtensionCleaner implements IWorkbenchContribution {

	constructor(
		@IExtensionManagementService private readonly extensionManagementService: IExtensionManagementService,
		@ILogService private readonly logService: ILogService,
	) {
		this.removeLegacyExtensions();
	}

	private async removeLegacyExtensions(): Promise<void> {
		try {
			const installed = await this.extensionManagementService.getInstalled(ExtensionType.User);
			const legacy = installed.filter(e => LEGACY_AMYPO_EXTENSION_IDS.includes(e.identifier.id.toLowerCase()));

			for (const extension of legacy) {
				try {
					this.logService.info(`[Amypo] Uninstalling legacy extension ${extension.identifier.id}@${extension.manifest.version}`);
					await this.extensionManagementService.uninstall(extension);
				} catch (error) {
					this.logService.error(`[Amypo] Failed to uninstall legacy extension ${extension.identifier.id}`, error);
				}
			}
		} catch (error) {
			this.logService.error('[Amypo] Legacy extension cleanup failed', error);
		}
	}
}
