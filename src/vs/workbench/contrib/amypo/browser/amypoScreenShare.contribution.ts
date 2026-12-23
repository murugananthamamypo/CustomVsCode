/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { isLinux } from '../../../../base/common/platform.js';
import { localize } from '../../../../nls.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IStatusbarService, ShowTooltipCommand, StatusbarAlignment } from '../../../services/statusbar/browser/statusbar.js';

/**
 * Shows in the status bar whether this build blocks screen capture (student build)
 * or allows screen sharing (faculty build). Content protection is set in windowImpl.ts
 * and is not supported by the OS on Linux, so Linux always reports sharing as allowed.
 */
class AmypoScreenShareStatus extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.amypoScreenShareStatus';

	constructor(
		@IStatusbarService statusbarService: IStatusbarService,
		@IProductService productService: IProductService,
	) {
		super();

		const isProtected = productService.amypoContentProtection !== false && !isLinux;
		const text = isProtected
			? localize('amypo.screenShare.protected', "$(lock) Screen Share: Blocked")
			: localize('amypo.screenShare.allowed', "$(broadcast) Screen Share: Allowed");
		const tooltip = isProtected
			? localize('amypo.screenShare.protectedTooltip', "Student build: this window is hidden from screenshots, screen recording and screen sharing (e.g. Google Meet).")
			: localize('amypo.screenShare.allowedTooltip', "Faculty build: this window can be captured and shared in Google Meet and other screen sharing tools.");

		this._register(statusbarService.addEntry({
			name: localize('amypo.screenShare.name', "Screen Share Status"),
			text,
			ariaLabel: tooltip,
			tooltip,
			command: ShowTooltipCommand,
			kind: isProtected ? 'error' : undefined,
		}, AmypoScreenShareStatus.ID, StatusbarAlignment.LEFT, -Number.MAX_VALUE));
	}
}

registerWorkbenchContribution2(AmypoScreenShareStatus.ID, AmypoScreenShareStatus, WorkbenchPhase.AfterRestored);
