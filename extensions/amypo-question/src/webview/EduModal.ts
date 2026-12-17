/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from "vscode";
import axios from "axios";
import * as https from "https";

export interface ICourseInfo {
	course_name: string;
	topic_name?: string;
	module_name: string;
	course_type?: number;
	test_type?: string;
	languages?: string[];
	errorMessage?: string | null;
	version?: string;
	shouldRestore?: boolean;
	user_name?: string;
	user_email?: string;
	user_roll_no?: string;
	user_college?: string;
	user_department?: string;
	user_batch?: string;
	user_section?: string;
	storageUrl?: string;
	timer?: number;
}

/** Amypo colour + font tokens, shared by every page of the panel. The only place colours are defined. */
const AMY_THEME_TOKENS = `
                /* ═══ AMYPO DESIGN TOKENS ═══
                   Palette = the Amypo website (next): Tailwind emerald brand + its error/warning tokens.
                   Every colour is defined ONLY here; the rest of the panel uses var(--amy-*). */
                :root {
                    /* Raw palette */
                    --amy-emerald-50: #ecfdf5;
                    --amy-emerald-100: #d1fae5;
                    --amy-emerald-300: #6ee7b7;
                    --amy-emerald-400: #34d399;
                    --amy-emerald-500: #10b981;
                    --amy-emerald-600: #059669;
                    --amy-emerald-700: #047857;
                    --amy-error: #ff6a55;
                    --amy-error-deep: #d63c27;
                    --amy-error-light: #ff8a78;
                    --amy-warning: #f59e0b;
                    --amy-warning-deep: #b45309;
                    --amy-warning-light: #fbbf24;
                    --amy-white: #ffffff;
                    --amy-black: #000000;
                    --amy-gray-500: #737373;

                    /* Fonts */
                    --amy-font: 'Poppins', var(--vscode-font-family, system-ui), -apple-system, 'Segoe UI', sans-serif;
                    --amy-mono: var(--vscode-editor-font-family, Consolas, 'Courier New', monospace);

                    /* Semantic colours (light theme) */
                    --amy-primary: var(--amy-emerald-600);
                    --amy-primary-hover: var(--amy-emerald-700);
                    --amy-primary-text: var(--amy-emerald-700);
                    --amy-on-primary: var(--amy-white);
                    --amy-on-primary-muted: color-mix(in srgb, var(--amy-white) 85%, transparent);
                    --amy-success: var(--amy-emerald-500);
                    --amy-success-text: var(--amy-emerald-700);
                    --amy-danger: var(--amy-error);
                    --amy-danger-text: var(--amy-error-deep);
                    --amy-warning-text: var(--amy-warning-deep);

                    --amy-primary-soft: color-mix(in srgb, var(--amy-emerald-500) 12%, transparent);
                    --amy-success-soft: color-mix(in srgb, var(--amy-emerald-500) 12%, transparent);
                    --amy-danger-soft: color-mix(in srgb, var(--amy-error) 12%, transparent);
                    --amy-warning-soft: color-mix(in srgb, var(--amy-warning) 14%, transparent);
                    --amy-primary-glow: color-mix(in srgb, var(--amy-emerald-600) 28%, transparent);

                    /* Surfaces follow the student's VS Code theme */
                    --amy-bg: var(--vscode-editor-background, var(--amy-white));
                    --amy-surface: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, var(--amy-emerald-50)));
                    --amy-subtle: color-mix(in srgb, var(--amy-gray-500) 9%, transparent);
                    --amy-hover: var(--vscode-list-hoverBackground, var(--amy-subtle));
                    --amy-fg: var(--vscode-foreground, var(--amy-black));
                    --amy-muted: var(--vscode-descriptionForeground, var(--amy-gray-500));
                    --amy-border: var(--vscode-widget-border, color-mix(in srgb, var(--amy-gray-500) 22%, transparent));
                    --amy-focus: var(--amy-primary);
                    --amy-scrollbar: var(--vscode-scrollbarSlider-background, color-mix(in srgb, var(--amy-gray-500) 25%, transparent));
                    --amy-scrollbar-hover: var(--vscode-scrollbarSlider-hoverBackground, color-mix(in srgb, var(--amy-gray-500) 40%, transparent));
                    --amy-scrim: color-mix(in srgb, var(--amy-black) 50%, transparent);
                    --amy-paper: var(--amy-white);

                    /* SRS search highlight */
                    --amy-highlight: color-mix(in srgb, var(--amy-warning-light) 45%, transparent);
                    --amy-highlight-border: color-mix(in srgb, var(--amy-warning) 70%, transparent);
                    --amy-highlight-active: color-mix(in srgb, var(--amy-emerald-400) 55%, transparent);
                    --amy-highlight-active-border: var(--amy-emerald-700);

                    --amy-radius-sm: 6px;
                    --amy-radius: 10px;
                    --amy-radius-lg: 14px;
                    --amy-shadow-sm: 0 1px 2px color-mix(in srgb, var(--amy-black) 6%, transparent);
                    --amy-shadow: 0 6px 20px color-mix(in srgb, var(--amy-black) 12%, transparent);
                    --amy-shadow-lg: 0 20px 48px color-mix(in srgb, var(--amy-black) 28%, transparent);
                    --amy-ease: cubic-bezier(0.16, 1, 0.3, 1);
                }
                /* Dark themes: the website's dark-mode pattern (emerald-400 text) */
                body.vscode-dark, body.vscode-high-contrast {
                    --amy-primary-text: var(--amy-emerald-400);
                    --amy-success-text: var(--amy-emerald-400);
                    --amy-danger-text: var(--amy-error-light);
                    --amy-warning-text: var(--amy-warning-light);
                    --amy-primary-soft: color-mix(in srgb, var(--amy-emerald-500) 18%, transparent);
                    --amy-success-soft: color-mix(in srgb, var(--amy-emerald-500) 16%, transparent);
                    --amy-danger-soft: color-mix(in srgb, var(--amy-error) 16%, transparent);
                    --amy-shadow: 0 6px 20px color-mix(in srgb, var(--amy-black) 35%, transparent);
                    --amy-shadow-lg: 0 20px 48px color-mix(in srgb, var(--amy-black) 55%, transparent);
                }
`;

export class EduViewProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = "amypoEduView";
	private _view?: vscode.WebviewView;
	private _courseInfo?: ICourseInfo;
	private _lastMessage?: any;
	private _webviewReady = false;
	private _onConfirm?: () => void;

	constructor(private readonly _extensionUri: vscode.Uri) {}

	public resolveWebviewView(
		webviewView: vscode.WebviewView,
		_context: vscode.WebviewViewResolveContext,
		_token: vscode.CancellationToken,
	) {
		this._view = webviewView;
		webviewView.webview.options = {
			enableScripts: true,
			localResourceRoots: [this._extensionUri],
		};
		webviewView.description = "Amypo Question Panel";
		webviewView.webview.onDidReceiveMessage(async (message) => {
			switch (message.command) {
				case "ready":
					this._webviewReady = true;
					// Re-send last state if we have it
					if (this._lastMessage) {
						setTimeout(() => {
							this.postMessage(this._lastMessage);
						}, 100);
					}
					// Notify extension that webview is ready (for session restore)
					// Clear before calling: the callback may register the next ready callback
					// (e.g. updateView + setOnReady during session restore), which must survive.
					if (this._onReady) {
						const onReady = this._onReady;
						this._onReady = undefined;
						onReady();
					}
					break;
				case "reload":
					if (this._onReload) {
						this._onReload();
					}
					break;
				case "save":
					if (this._onSave) {
						this._onSave();
					}
					break;
				case "verify":
					if (this._onVerify) {
						this._onVerify();
					}
					break;
				case "pull":
					if (this._onPull) {
						this._onPull();
					}
					break;
				case "submit":
					if (this._onSubmit) {
						this._onSubmit();
					}
					break;
				case "startTest":
					if (this._onConfirm) {
						this._onConfirm();
					}
					break;
				case "fetchPdf":
					try {
						const pdfUrl = message.url;
						if (pdfUrl) {
							const agent = new https.Agent({ rejectUnauthorized: false });
							const response = await axios.get(encodeURI(pdfUrl), {
								responseType: "arraybuffer",
								httpsAgent: agent,
								headers: {
									"x-client-key":
										"9f3a7c1d5e8b2a6f4c0d7e1b9a3f6c8d2e5a7b1c4d9f0e6a3b8c2d5f7a1e9c0",
								},
							});
							const base64 = Buffer.from(response.data).toString("base64");
							webviewView.webview.postMessage({
								command: "pdfData",
								data: base64,
							});
						}
					} catch (err: any) {
						console.error("[Amypo] Error downloading PDF:", err);
						webviewView.webview.postMessage({
							command: "pdfDataError",
							error: err?.message || "Failed to download PDF",
						});
					}
					break;
			}
		});

		// ✅ Always set HTML immediately
		if (this._courseInfo) {
			this._view.webview.html = this._getHtml(
				this._view.webview,
				this._extensionUri,
				this._courseInfo,
			);
		} else if (!this._view.webview.html) {
			// Show loading state until courseInfo arrives
			this._view.webview.html = this._getLoadingHtml();
		}
	}

	private _onReload?: () => void;
	private _onSave?: () => void;
	private _onVerify?: () => void;
	private _onPull?: () => void;
	private _onSubmit?: () => void;
	private _onReady?: () => void;

	public setOnReload(callback: () => void) {
		this._onReload = callback;
	}
	public setOnSave(callback: () => void) {
		this._onSave = callback;
	}
	public setOnVerify(callback: () => void) {
		this._onVerify = callback;
	}
	public setOnPull(callback: () => void) {
		this._onPull = callback;
	}
	public setOnSubmit(callback: () => void) {
		this._onSubmit = callback;
	}
	public setOnReady(callback: () => void) {
		if (this._webviewReady) {
			// Webview already fired ready — call immediately
			console.log(
				"[Amypo] Webview already ready — firing callback immediately",
			);
			setTimeout(callback, 100);
		} else {
			this._onReady = callback;
		}
	}

	public updateView(courseInfo: ICourseInfo, onConfirm: () => void) {
		this._courseInfo = courseInfo;
		this._onConfirm = onConfirm;
		this._webviewReady = false; // Reset — new HTML will fire 'ready' again

		if (this._view) {
			this._view.webview.html = this._getHtml(
				this._view.webview,
				this._extensionUri,
				courseInfo,
			);
			this._view.show?.(true);
		}
	}

	/** True once real panel content (not the "Loading Amypo..." placeholder) was set in this extension host. */
	public get hasContent(): boolean {
		return !!this._courseInfo;
	}

	/**
	 * Shows the question panel and delivers `message` (loaded question or error) once it has
	 * loaded. The message is replayed by the 'ready' handler, so it cannot be lost to the
	 * placeholder page, which has no message handler.
	 */
	public showWithMessage(courseInfo: ICourseInfo, message: any) {
		this._lastMessage = message;
		this.updateView(courseInfo, this._onConfirm ?? (() => { }));
	}

	public postMessage(message: any) {
		// Transient states are not replayed when the webview reloads
		if (message?.state !== "status" && message?.state !== "initProgress") {
			this._lastMessage = message;
		}
		if (this._view) {
			this._view.webview.postMessage(message);
		}
	}

	private _getLoadingHtml(): string {
		return `<!DOCTYPE html>
        <html><head><style>${AMY_THEME_TOKENS}
            body { display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;
                background: var(--amy-bg); color: var(--amy-muted); font-family: var(--amy-font); }
            .spinner { border: 3px solid var(--amy-primary-soft); border-top-color: var(--amy-primary); width: 30px; height: 30px;
                border-radius: 50%; animation: spin 0.9s linear infinite; margin: 0 auto 14px; }
            @keyframes spin { to { transform: rotate(360deg); } }
        </style></head><body>
            <div style="text-align:center;">
                <div class="spinner"></div>
                <div>Loading Amypo…</div>
            </div>
            <script>
                const vscode = acquireVsCodeApi();
                vscode.postMessage({ command: 'ready' });
            </script>
        </body></html>`;
	}

	private _getHtml(
		webview: vscode.Webview,
		extensionUri: vscode.Uri,
		courseInfo: ICourseInfo,
	) {
		const nonce = getNonce();
		const logoUri = webview.asWebviewUri(
			vscode.Uri.joinPath(extensionUri, "logo.png"),
		);

		const languagesHtml =
			courseInfo.languages && courseInfo.languages.length > 0
				? `<div class="languages">
				${courseInfo.languages.map((l: any) => `<span class="lang-tag">${l}</span>`).join("")}
			   </div>`
				: "";

		const userInitials =
			(courseInfo.user_name || "")
				.trim()
				.split(/\s+/)
				.filter(Boolean)
				.slice(0, 2)
				.map((w) => w[0].toUpperCase())
				.join("") || "Me";
		const languageChips = (courseInfo.languages || [])
			.map((l: any) => `<span class="q-meta-chip">${l}</span>`)
			.join("");

		return `<!DOCTYPE html>
        <html lang="en" style="height: 100%; margin: 0; padding: 0; overflow: hidden;">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; script-src 'nonce-${nonce}' https://cdnjs.cloudflare.com; worker-src https://cdnjs.cloudflare.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-src https://1102amy21.amypo.ai https://endpoint.amypo.ai https://docs.google.com https://drive.google.com https://mozilla.github.io blob: data:; object-src 'none';">
            <script nonce="${nonce}" src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js"></script>
            <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap">
            <style>
${AMY_THEME_TOKENS}
                * { box-sizing: border-box; }

                html, body {
                    margin: 0;
                    padding: 0;
                    width: 100%;
                    height: 100%;
                    overflow: hidden;
                    background: var(--amy-bg);
                    color: var(--amy-fg);
                    font-family: var(--amy-font);
                    font-size: 13px;
                    line-height: 1.5;
                    -webkit-font-smoothing: antialiased;
                }
                button, input { font-family: inherit; }
                button:focus-visible, input:focus-visible, [tabindex]:focus-visible {
                    outline: 2px solid var(--amy-focus);
                    outline-offset: 2px;
                }

                ::-webkit-scrollbar { width: 6px; height: 6px; }
                ::-webkit-scrollbar-track { background: transparent; }
                ::-webkit-scrollbar-thumb {
                    background: var(--amy-scrollbar);
                    border-radius: 4px;
                }
                ::-webkit-scrollbar-thumb:hover {
                    background: var(--amy-scrollbar-hover);
                }

                @keyframes modalFadeIn {
                    from { opacity: 0; transform: translateY(8px) scale(0.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                @keyframes amySpin { to { transform: rotate(360deg); } }

                /* ═══ SHARED BUTTONS ═══ */
                .btn-start, .result-done-btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    background: var(--amy-primary);
                    color: var(--amy-on-primary);
                    border: none;
                    border-radius: var(--amy-radius);
                    font-weight: 600;
                    cursor: pointer;
                    transition: background 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
                    box-shadow: 0 4px 14px var(--amy-primary-glow);
                }
                .btn-start { padding: 12px 24px; font-size: 14px; width: 100%; }
                .btn-start:hover, .result-done-btn:hover {
                    background: var(--amy-primary-hover);
                    transform: translateY(-1px);
                }
                .btn-start:active, .result-done-btn:active { transform: translateY(0); }

                /* ═══ WELCOME & GUIDELINES ═══ */
                #modal-wrapper {
                    position: absolute;
                    inset: 0;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    overflow-y: auto;
                    padding: 24px;
                    background: var(--amy-bg);
                    z-index: 100;
                }
                #modal-content {
                    background: var(--amy-surface);
                    border: 1px solid var(--amy-border);
                    border-radius: var(--amy-radius-lg);
                    width: 100%;
                    max-width: 460px;
                    padding: 36px 32px;
                    text-align: center;
                    box-shadow: var(--amy-shadow);
                    animation: modalFadeIn 0.3s var(--amy-ease);
                }
                .illustration {
                    max-width: 120px;
                    height: auto;
                    margin: 0 auto 20px;
                    display: block;
                }
                .title {
                    font-size: 20px;
                    font-weight: 700;
                    letter-spacing: -0.2px;
                    margin-bottom: 4px;
                    text-transform: capitalize;
                }
                .subtext {
                    font-size: 13px;
                    color: var(--amy-muted);
                    margin-bottom: 20px;
                }
                .languages {
                    display: flex;
                    flex-wrap: wrap;
                    justify-content: center;
                    gap: 6px;
                    margin-bottom: 24px;
                }
                .lang-tag {
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                    padding: 3px 12px;
                    border-radius: 999px;
                    font-size: 11px;
                    font-weight: 600;
                }
                .buttons { display: flex; flex-direction: column; gap: 12px; }
                .welcome-error {
                    color: var(--amy-danger-text);
                    background: var(--amy-danger-soft);
                    border: 1px solid var(--amy-danger);
                    border-radius: var(--amy-radius);
                    padding: 12px;
                    margin-top: 16px;
                    font-weight: 500;
                }
                .guidelines-title {
                    font-size: 17px;
                    font-weight: 700;
                    margin-bottom: 18px;
                }
                .guidelines-list {
                    list-style: none;
                    padding: 0;
                    margin: 0 0 24px 0;
                    font-size: 12.5px;
                    color: var(--amy-fg);
                    text-align: left;
                    max-height: 340px;
                    overflow-y: auto;
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                }
                .guidelines-list li {
                    display: flex;
                    align-items: flex-start;
                    gap: 10px;
                    line-height: 1.55;
                    background: var(--amy-subtle);
                    padding: 10px 14px;
                    border-radius: var(--amy-radius);
                }
                .bullet-icon {
                    min-width: 7px;
                    height: 7px;
                    background: var(--amy-primary);
                    border-radius: 50%;
                    margin-top: 7px;
                }

                /* ═══ QUESTION UI SHELL ═══ */
                #question-ui {
                    display: none;
                    position: absolute;
                    inset: 0;
                    flex-direction: column;
                    overflow: hidden;
                    background: var(--amy-bg);
                }
                .topbar {
                    background: var(--amy-surface);
                    padding: 8px 14px;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    border-bottom: 1px solid var(--amy-border);
                    gap: 10px;
                    flex-shrink: 0;
                    position: relative;
                    z-index: 50;
                }
                .topbar-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
                .logo-container { display: flex; align-items: center; }
                .logo { height: 22px; width: auto; display: block; }
                .breadcrumb-wrapper {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    font-size: 12px;
                    color: var(--amy-muted);
                    border-left: 1px solid var(--amy-border);
                    padding-left: 10px;
                    white-space: nowrap;
                    overflow: hidden;
                    min-width: 0;
                }
                .breadcrumb-course {
                    font-weight: 600;
                    color: var(--amy-fg);
                    max-width: 160px;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .breadcrumb-divider { opacity: 0.5; }
                .breadcrumb-module { max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
                .topbar-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }

                .ui-icon {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    vertical-align: middle;
                    flex-shrink: 0;
                    line-height: 1;
                }
                .ui-icon svg { display: block; stroke: currentColor; }

                .meta-chip {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    padding: 4px 10px;
                    background: var(--amy-subtle);
                    border: 1px solid transparent;
                    border-radius: 999px;
                    font-size: 11.5px;
                    font-weight: 500;
                    cursor: pointer;
                    user-select: none;
                    transition: background 0.15s ease, border-color 0.15s ease;
                }
                .meta-chip:hover { background: var(--amy-hover); border-color: var(--amy-border); }
                .meta-chip .chip-caret { font-size: 8px; opacity: 0.6; }

                .timer-pill {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    background: var(--amy-success-soft);
                    color: var(--amy-success-text);
                    padding: 4px 11px;
                    border-radius: 999px;
                    font-size: 12px;
                    font-weight: 600;
                    font-variant-numeric: tabular-nums;
                }
                .timer-pulse {
                    width: 7px;
                    height: 7px;
                    background: var(--amy-success);
                    border-radius: 50%;
                    animation: pulseDot 2s infinite ease-in-out;
                }
                @keyframes pulseDot {
                    0%, 100% { opacity: 1; transform: scale(1); }
                    50% { opacity: 0.4; transform: scale(0.85); }
                }
                .version-tag {
                    font-size: 10.5px;
                    color: var(--amy-muted);
                    padding: 2px 8px;
                    border-radius: 999px;
                    border: 1px solid var(--amy-border);
                    font-weight: 500;
                }

                .tooltip-container { position: relative; }
                .tooltip-content {
                    display: none;
                    position: absolute;
                    top: calc(100% + 6px);
                    right: 0;
                    background: var(--amy-surface);
                    border: 1px solid var(--amy-border);
                    border-radius: var(--amy-radius);
                    box-shadow: var(--amy-shadow);
                    padding: 14px 16px;
                    z-index: 1000;
                    font-size: 12px;
                    min-width: 250px;
                    max-width: 320px;
                    animation: modalFadeIn 0.15s ease-out;
                }
                .tooltip-container:hover .tooltip-content,
                .tooltip-container:focus-within .tooltip-content { display: block; }
                .tooltip-title {
                    font-size: 12.5px;
                    font-weight: 600;
                    margin-bottom: 10px;
                    padding-bottom: 8px;
                    border-bottom: 1px solid var(--amy-border);
                    display: flex;
                    align-items: center;
                    gap: 6px;
                }
                .tooltip-grid { display: flex; flex-direction: column; gap: 6px; }
                .tooltip-row { display: flex; justify-content: space-between; gap: 12px; line-height: 1.4; }
                .tooltip-row .k { color: var(--amy-muted); white-space: nowrap; }
                .tooltip-row .v { font-weight: 500; text-align: right; overflow: hidden; text-overflow: ellipsis; }

                /* ═══ MAIN CONTENT ═══ */
                .main-layout {
                    flex: 1;
                    min-height: 0;
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    position: relative;
                    margin: 12px;
                    z-index: 1;
                }
                .content-area {
                    flex: 1;
                    min-height: 0;
                    background: var(--amy-bg);
                    border-radius: var(--amy-radius-lg);
                    border: 1px solid var(--amy-border);
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    box-shadow: var(--amy-shadow-sm);
                }
                .content-header {
                    padding: 8px 10px;
                    border-bottom: 1px solid var(--amy-border);
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    background: var(--amy-surface);
                    gap: 8px;
                }
                .tab-segment-group {
                    display: flex;
                    align-items: center;
                    background: var(--amy-subtle);
                    padding: 3px;
                    border-radius: var(--amy-radius);
                    gap: 2px;
                }
                .tab-btn {
                    padding: 6px 14px;
                    cursor: pointer;
                    font-size: 12px;
                    font-weight: 500;
                    color: var(--amy-muted);
                    border-radius: 8px;
                    border: none;
                    background: transparent;
                    transition: all 0.2s var(--amy-ease);
                    display: flex;
                    align-items: center;
                    gap: 4px;
                    user-select: none;
                }
                .tab-btn:hover { color: var(--amy-fg); }
                .tab-btn.active {
                    color: var(--amy-primary-text);
                    background: var(--amy-bg);
                    font-weight: 600;
                    box-shadow: var(--amy-shadow-sm);
                }
                .tab-badge {
                    font-size: 9.5px;
                    padding: 1px 6px;
                    border-radius: 999px;
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                    font-weight: 600;
                }
                .header-actions { display: flex; align-items: center; gap: 6px; }
                .icon-action-btn {
                    padding: 5px 11px;
                    border-radius: 8px;
                    border: 1px solid var(--amy-border);
                    background: transparent;
                    color: var(--amy-fg);
                    font-size: 11.5px;
                    font-weight: 500;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    transition: all 0.15s ease;
                }
                .icon-action-btn:hover { background: var(--amy-primary-soft); border-color: var(--amy-primary); color: var(--amy-primary-text); }

                .q-header-row {
                    display: flex;
                    align-items: flex-start;
                    justify-content: space-between;
                    gap: 12px;
                    margin-bottom: 18px;
                    padding-bottom: 14px;
                    border-bottom: 1px solid var(--amy-border);
                }
                .q-title {
                    font-size: 18px;
                    font-weight: 700;
                    letter-spacing: -0.2px;
                    line-height: 1.35;
                    margin: 0;
                }
                .marks-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    background: var(--amy-warning-soft);
                    color: var(--amy-warning-text);
                    border-radius: 999px;
                    padding: 4px 11px;
                    font-size: 11.5px;
                    font-weight: 600;
                    white-space: nowrap;
                }
                .q-description {
                    font-size: 13.5px;
                    line-height: 1.75;
                    margin-bottom: 24px;
                    overflow-wrap: break-word;
                }
                #q-content, #q-content * {
                    user-select: none !important;
                    -webkit-user-select: none !important;
                    -webkit-user-drag: none !important;
                }
                .q-description *, .q-title * {
                    color: var(--amy-fg) !important;
                    font-family: var(--amy-font) !important;
                }
                .q-description pre, .q-description code, .q-description pre *, .q-description code * {
                    font-family: var(--amy-mono) !important;
                }
                .q-description img {
                    max-width: 100%;
                    height: auto;
                    margin: 16px 0 24px 0;
                    border-radius: var(--amy-radius);
                    display: block !important;
                    float: none !important;
                    border: 1px solid var(--amy-border);
                }
                .q-description ul, .q-description ol { padding-left: 22px; margin-bottom: 16px; }
                .q-description li { margin-bottom: 6px; line-height: 1.65; }
                .q-description table {
                    width: 100%;
                    border-collapse: collapse;
                    margin: 18px 0;
                    border: 1px solid var(--amy-border);
                }
                .q-description th {
                    background: var(--amy-subtle);
                    font-weight: 600;
                    border: 1px solid var(--amy-border);
                    padding: 8px 12px;
                    text-align: left;
                }
                .q-description td { border: 1px solid var(--amy-border); padding: 8px 12px; text-align: left; }
                .q-description pre {
                    background: var(--amy-subtle);
                    border: 1px solid var(--amy-border);
                    padding: 14px;
                    border-radius: var(--amy-radius);
                    overflow-x: auto;
                    margin: 16px 0;
                    font-size: 12.5px;
                    line-height: 1.55;
                }
                .q-description code {
                    background: var(--amy-subtle);
                    padding: 2px 6px;
                    border-radius: 4px;
                    font-size: 12px;
                }
                .error-view {
                    display: none;
                    text-align: center;
                    margin: 40px auto 0;
                    padding: 24px;
                    max-width: 420px;
                }
                .error-view h2 {
                    font-size: 15px;
                    font-weight: 600;
                    color: var(--amy-danger-text);
                    background: var(--amy-danger-soft);
                    border-radius: var(--amy-radius);
                    padding: 14px 16px;
                    margin: 0;
                }

                /* ═══ SRS DOCUMENT ═══ */
                #src-view {
                    flex: 1;
                    display: none;
                    overflow: hidden;
                    background: var(--amy-bg);
                    position: relative;
                    user-select: none;
                    -webkit-user-select: none;
                }
                .srs-toolbar {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    flex-wrap: wrap;
                    padding: 8px 12px;
                    background: var(--amy-surface);
                    border-bottom: 1px solid var(--amy-border);
                    position: relative;
                    z-index: 70;
                    gap: 8px;
                }
                .srs-toolbar-group { display: flex; align-items: center; gap: 6px; }
                .srs-btn {
                    background: transparent;
                    color: var(--amy-fg);
                    border: 1px solid var(--amy-border);
                    border-radius: 8px;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 28px;
                    height: 28px;
                    padding: 0;
                    transition: all 0.15s ease;
                }
                .srs-btn:hover { background: var(--amy-primary-soft); border-color: var(--amy-primary); color: var(--amy-primary-text); }
                .srs-zoom-val {
                    font-size: 12px;
                    font-weight: 600;
                    min-width: 44px;
                    text-align: center;
                    font-variant-numeric: tabular-nums;
                }
                .srs-search-input {
                    background: var(--vscode-input-background, var(--amy-bg));
                    color: var(--vscode-input-foreground, var(--amy-fg));
                    border: 1px solid var(--vscode-input-border, var(--amy-border));
                    border-radius: 8px;
                    padding: 4px 10px;
                    font-size: 12px;
                    height: 28px;
                    width: 150px;
                    outline: none;
                    transition: border-color 0.15s;
                }
                .srs-search-input:focus { border-color: var(--amy-primary); }
                .srs-search-results {
                    font-size: 11px;
                    color: var(--amy-muted);
                    min-width: 60px;
                    text-align: center;
                    font-variant-numeric: tabular-nums;
                }

                /* ═══ HEADER (approach A) ═══ */
                .brand-mark {
                    width: 30px;
                    height: 30px;
                    border-radius: 8px;
                    background: var(--amy-primary-soft);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                    overflow: hidden;
                }
                .brand-mark .logo { height: 18px; max-width: 24px; object-fit: contain; }
                .topbar-titles { min-width: 0; }
                .topbar-title {
                    font-size: 14px;
                    font-weight: 600;
                    line-height: 1.25;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    text-transform: capitalize;
                }
                .topbar-sub {
                    font-size: 11px;
                    color: var(--amy-muted);
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .avatar-btn {
                    width: 32px;
                    height: 32px;
                    border-radius: 50%;
                    border: 1px solid var(--amy-border);
                    background: var(--amy-subtle);
                    color: var(--amy-fg);
                    font-size: 11.5px;
                    font-weight: 600;
                    cursor: pointer;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    transition: border-color 0.15s ease, background 0.15s ease;
                }
                .avatar-btn:hover { border-color: var(--amy-primary); background: var(--amy-primary-soft); }
                .tooltip-title-gap { margin-top: 14px; }

                .status-strip {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    padding: 6px 14px;
                    background: var(--amy-bg);
                    border-bottom: 1px solid var(--amy-border);
                    font-size: 11.5px;
                    color: var(--amy-muted);
                    flex-shrink: 0;
                }
                .status-save { display: inline-flex; align-items: center; gap: 5px; min-width: 0; white-space: nowrap; }
                .status-save .ui-icon { color: var(--amy-muted); }
                .status-save.saved .ui-icon { color: var(--amy-success-text); }
                .status-check { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; }
                .mini-track { width: 64px; height: 5px; border-radius: 999px; background: var(--amy-subtle); overflow: hidden; display: inline-block; }
                .mini-fill { display: block; height: 100%; width: 0; border-radius: 999px; background: var(--amy-primary); transition: width 0.4s var(--amy-ease); }
                .mini-fill.state-pass { background: var(--amy-success); }
                .mini-fill.state-partial { background: var(--amy-warning); }
                .mini-fill.state-fail { background: var(--amy-danger); }
                .status-check-val { color: var(--amy-fg); font-weight: 600; font-variant-numeric: tabular-nums; }

                .tab-badge-result.state-pass { background: var(--amy-success-soft); color: var(--amy-success-text); }
                .tab-badge-result.state-partial { background: var(--amy-warning-soft); color: var(--amy-warning-text); }
                .tab-badge-result.state-fail { background: var(--amy-danger-soft); color: var(--amy-danger-text); }

                /* ═══ QUESTION META + HOW TO COMPLETE ═══ */
                .q-meta { display: flex; flex-wrap: wrap; gap: 6px; margin: -6px 0 16px; }
                .q-meta:empty { display: none; }
                .q-meta-chip {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    padding: 3px 10px;
                    border-radius: 999px;
                    background: var(--amy-subtle);
                    color: var(--amy-muted);
                    font-size: 11.5px;
                    font-weight: 500;
                }
                .q-header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
                .help-btn {
                    height: 28px;
                    padding: 0 9px;
                    border-radius: 999px;
                    border: 1px solid var(--amy-border);
                    background: var(--amy-bg);
                    color: var(--amy-muted);
                    font-size: 11.5px;
                    font-weight: 600;
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    cursor: help;
                    transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
                }
                .help-btn:hover, .howto-container:focus-within .help-btn {
                    border-color: var(--amy-primary);
                    color: var(--amy-primary-text);
                    background: var(--amy-primary-soft);
                }
                .help-btn.complete { color: var(--amy-primary-text); border-color: var(--amy-primary); }
                .help-count { font-variant-numeric: tabular-nums; }
                .howto-popover { min-width: 260px; }
                .howto-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
                .howto-step {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    font-size: 12.5px;
                    color: var(--amy-muted);
                }
                .howto-dot {
                    width: 16px;
                    height: 16px;
                    border-radius: 50%;
                    border: 1.5px solid var(--amy-border);
                    flex-shrink: 0;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 9px;
                    color: var(--amy-on-primary);
                }
                .howto-step.current { color: var(--amy-fg); font-weight: 500; }
                .howto-step.current .howto-dot { border-color: var(--amy-primary); box-shadow: inset 0 0 0 3px var(--amy-primary-soft); }
                .howto-step.done { color: var(--amy-fg); }
                .howto-step.done .howto-dot { background: var(--amy-primary); border-color: var(--amy-primary); }
                .howto-step.done .howto-dot::after { content: '✓'; }

                /* ═══ ACTION BAR ═══
                   Check verify = the one filled primary button. Save / Pull = small icon buttons
                   (work auto-saves). Final submit = outline, and asks for confirmation. */
                .action-bar {
                    flex-shrink: 0;
                    display: grid;
                    grid-template-columns: auto auto minmax(0, 1fr) minmax(0, 1fr);
                    align-items: center;
                    gap: 8px;
                    padding: 10px 12px;
                    background: var(--amy-surface);
                    border-top: 1px solid var(--amy-border);
                    z-index: 50;
                }
                .btn-icon, .btn-verify, .btn-submit, .btn-ghost, .btn-confirm {
                    height: 42px;
                    border-radius: var(--amy-radius);
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 7px;
                    font-size: 13px;
                    font-weight: 600;
                    cursor: pointer;
                    white-space: nowrap;
                    transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.15s ease;
                    min-width: 0;
                }
                .btn-icon {
                    padding: 0 12px;
                    background: var(--amy-bg);
                    color: var(--amy-fg);
                    border: 1px solid var(--amy-border);
                }
                .btn-icon:hover:not(:disabled) { border-color: var(--amy-primary); color: var(--amy-primary-text); background: var(--amy-primary-soft); }
                .btn-icon:has(.btn-spinner[style*="block"]) .ui-icon { display: none; }
                .btn-verify {
                    padding: 0 14px;
                    background: var(--amy-primary);
                    color: var(--amy-on-primary);
                    border: none;
                    box-shadow: 0 4px 12px var(--amy-primary-glow);
                }
                .btn-verify:hover:not(:disabled) { background: var(--amy-primary-hover); transform: translateY(-1px); }
                .btn-submit {
                    padding: 0 14px;
                    background: transparent;
                    color: var(--amy-primary-text);
                    border: 1.5px solid var(--amy-primary);
                }
                .btn-submit:hover:not(:disabled) { background: var(--amy-primary-soft); }
                .btn-submit:has(.btn-spinner[style*="block"]) .ui-icon { display: none; }
                .btn-icon:disabled, .btn-verify:disabled, .btn-submit:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }

                .sr-only {
                    position: absolute;
                    width: 1px;
                    height: 1px;
                    overflow: hidden;
                    clip: rect(0 0 0 0);
                    white-space: nowrap;
                }

                /* ═══ SUBMIT CONFIRMATION ═══ */
                .confirm-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 10001;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    padding: 20px;
                    background: var(--amy-scrim);
                    backdrop-filter: blur(3px);
                }
                .confirm-overlay.visible { display: flex; }
                .confirm-card {
                    width: 100%;
                    max-width: 360px;
                    background: var(--amy-surface);
                    border: 1px solid var(--amy-border);
                    border-radius: var(--amy-radius-lg);
                    box-shadow: var(--amy-shadow-lg);
                    padding: 24px 22px 20px;
                    text-align: center;
                    animation: modalFadeIn 0.25s var(--amy-ease);
                }
                .confirm-icon {
                    width: 44px;
                    height: 44px;
                    margin: 0 auto 12px;
                    border-radius: 12px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                }
                .confirm-icon.warn { background: var(--amy-warning-soft); color: var(--amy-warning-text); }
                .confirm-title { font-size: 15px; font-weight: 600; margin-bottom: 6px; }
                .confirm-text { font-size: 12.5px; color: var(--amy-muted); line-height: 1.55; margin-bottom: 18px; }
                .confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
                .btn-ghost { background: transparent; color: var(--amy-fg); border: 1px solid var(--amy-border); }
                .btn-ghost:hover { background: var(--amy-subtle); }
                .btn-confirm { background: var(--amy-primary); color: var(--amy-on-primary); border: none; }
                .btn-confirm:hover { background: var(--amy-primary-hover); }

                /* ═══ TOAST ═══ */
                #status-bar, .status-msg {
                    position: fixed !important;
                    top: 56px !important;
                    right: 14px !important;
                    left: auto !important;
                    z-index: 9000 !important;
                    font-size: 12px !important;
                    font-weight: 500 !important;
                    padding: 9px 12px 9px 14px !important;
                    border-radius: var(--amy-radius) !important;
                    box-shadow: var(--amy-shadow) !important;
                    max-width: calc(100% - 28px) !important;
                    background: var(--amy-surface) !important;
                    color: var(--amy-fg) !important;
                    border: 1px solid var(--amy-border) !important;
                    border-left: 4px solid var(--amy-primary) !important;
                    cursor: pointer !important;
                    line-height: 1.4 !important;
                    display: none;
                    align-items: center;
                    gap: 10px;
                }
                #status-bar.show {
                    display: inline-flex !important;
                    animation: toastSlideIn 0.25s var(--amy-ease) !important;
                }
                @keyframes toastSlideIn {
                    from { transform: translateX(16px); opacity: 0; }
                    to { transform: translateX(0); opacity: 1; }
                }
                #status-bar.success { border-left-color: var(--amy-success) !important; }
                #status-bar.error { border-left-color: var(--amy-danger) !important; }
                #status-bar.info { border-left-color: var(--amy-primary) !important; }
                .status-close-btn {
                    font-size: 15px;
                    opacity: 0.55;
                    line-height: 1;
                    cursor: pointer;
                    display: inline-flex;
                }
                .status-close-btn:hover { opacity: 1; }

                /* ═══ LOADERS ═══ */
                .loader-container {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    height: 100%;
                    color: var(--amy-muted);
                    gap: 14px;
                }
                .spinner {
                    border: 3px solid var(--amy-primary-soft);
                    width: 30px;
                    height: 30px;
                    border-radius: 50%;
                    border-top-color: var(--amy-primary);
                    animation: amySpin 0.9s linear infinite;
                }
                .btn-spinner {
                    width: 13px;
                    height: 13px;
                    border: 2px solid currentColor;
                    border-right-color: transparent;
                    border-radius: 50%;
                    animation: amySpin 0.8s linear infinite;
                    display: none;
                }
                #init-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 10000;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    padding: 16px;
                    background: var(--amy-scrim);
                    backdrop-filter: blur(3px);
                }
                #init-overlay.visible { display: flex; }
                #init-overlay .init-card, .verify-modal {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 8px;
                    padding: 28px 24px;
                    border-radius: var(--amy-radius-lg);
                    text-align: center;
                    background: var(--amy-surface);
                    border: 1px solid var(--amy-border);
                    box-shadow: var(--amy-shadow-lg);
                    animation: modalFadeIn 0.3s var(--amy-ease);
                }
                #init-overlay .init-card { min-width: 240px; max-width: 320px; }
                #init-overlay .init-title { font-weight: 600; font-size: 14px; margin-top: 6px; }
                #init-overlay .init-sub { font-size: 12px; color: var(--amy-muted); }

                /* ═══ VERIFY PROGRESS ═══ */
                .verify-overlay {
                    position: fixed;
                    inset: 0;
                    background: var(--amy-scrim);
                    backdrop-filter: blur(3px);
                    z-index: 9999;
                    display: none;
                    align-items: center;
                    justify-content: center;
                    padding: 20px;
                }
                .verify-modal { width: 100%; max-width: 360px; gap: 4px; }
                .verify-title { font-size: 15px; font-weight: 600; margin-top: 10px; }
                .verify-sub { font-size: 12px; color: var(--amy-muted); margin-bottom: 14px; }
                .verify-steps {
                    list-style: none;
                    padding: 0;
                    margin: 0;
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                    text-align: left;
                }
                .verify-step {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    padding: 9px 12px;
                    border-radius: var(--amy-radius);
                    font-size: 12.5px;
                    color: var(--amy-muted);
                    background: var(--amy-subtle);
                    transition: all 0.2s ease;
                }
                .verify-step .step-dot {
                    width: 18px;
                    height: 18px;
                    border-radius: 50%;
                    border: 2px solid var(--amy-border);
                    flex-shrink: 0;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 10px;
                    color: var(--amy-on-primary);
                }
                .verify-step.current { color: var(--amy-fg); font-weight: 600; background: var(--amy-primary-soft); }
                .verify-step.current .step-dot {
                    border-color: var(--amy-primary);
                    border-right-color: transparent;
                    animation: amySpin 0.8s linear infinite;
                }
                .verify-step.done { color: var(--amy-fg); }
                .verify-step.done .step-dot { background: var(--amy-success); border-color: var(--amy-success); }
                .verify-step.done .step-dot::after { content: '✓'; }

                /* ═══ RESULTS ═══ */
                .result-overlay {
                    position: fixed;
                    inset: 0;
                    background: var(--amy-scrim);
                    backdrop-filter: blur(4px);
                    -webkit-backdrop-filter: blur(4px);
                    z-index: 10000;
                    display: none;
                    align-items: flex-start;
                    justify-content: center;
                    overflow-y: auto;
                    padding: 24px 14px;
                }
                .result-modal {
                    margin: auto;
                    background: var(--amy-surface);
                    color: var(--amy-fg);
                    border: 1px solid var(--amy-border);
                    width: 100%;
                    max-width: 760px;
                    border-radius: var(--amy-radius-lg);
                    display: flex;
                    flex-direction: column;
                    animation: modalFadeIn 0.3s var(--amy-ease);
                    padding: 22px 24px;
                    box-shadow: var(--amy-shadow-lg);
                }
                .result-modal-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 14px;
                    margin-bottom: 16px;
                }
                .result-modal-title-group { display: flex; align-items: center; gap: 12px; min-width: 0; }
                .result-modal-icon-badge {
                    width: 40px;
                    height: 40px;
                    border-radius: 12px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-shrink: 0;
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                }
                .result-modal-icon-badge.state-pass { background: var(--amy-success-soft); color: var(--amy-success-text); }
                .result-modal-icon-badge.state-partial { background: var(--amy-warning-soft); color: var(--amy-warning-text); }
                .result-modal-icon-badge.state-fail { background: var(--amy-danger-soft); color: var(--amy-danger-text); }
                .result-modal-title-text { display: flex; flex-direction: column; min-width: 0; }
                .result-modal-title { font-size: 16px; font-weight: 700; line-height: 1.3; }
                .result-modal-subtitle { font-size: 12px; color: var(--amy-muted); margin-top: 2px; }
                .result-modal-header-actions { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
                .result-close {
                    cursor: pointer;
                    width: 32px;
                    height: 32px;
                    border-radius: 8px;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    background: transparent;
                    color: var(--amy-muted);
                    border: 1px solid var(--amy-border);
                    transition: all 0.15s ease;
                    flex-shrink: 0;
                }
                .result-close:hover { background: var(--amy-danger-soft); color: var(--amy-danger-text); border-color: var(--amy-danger); }

                .res-progress-tag {
                    font-size: 12px;
                    font-weight: 600;
                    padding: 4px 12px;
                    border-radius: 999px;
                    white-space: nowrap;
                    font-variant-numeric: tabular-nums;
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                }
                .res-progress-tag.state-pass { background: var(--amy-success-soft); color: var(--amy-success-text); }
                .res-progress-tag.state-partial { background: var(--amy-warning-soft); color: var(--amy-warning-text); }
                .res-progress-tag.state-fail { background: var(--amy-danger-soft); color: var(--amy-danger-text); }
                .res-progress-track {
                    width: 100%;
                    height: 8px;
                    border-radius: 999px;
                    background: var(--amy-subtle);
                    overflow: hidden;
                    margin-bottom: 16px;
                }
                .res-progress-fill {
                    height: 100%;
                    border-radius: 999px;
                    background: var(--amy-primary);
                    transition: width 0.5s var(--amy-ease);
                }
                .res-progress-fill.state-pass { background: var(--amy-success); }
                .res-progress-fill.state-partial { background: var(--amy-warning); }
                .res-progress-fill.state-fail { background: var(--amy-danger); }

                .result-cards {
                    display: grid;
                    grid-template-columns: repeat(4, 1fr);
                    gap: 10px;
                    margin-bottom: 20px;
                }
                .result-card {
                    border-radius: var(--amy-radius);
                    padding: 12px 14px;
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                    background: var(--amy-bg);
                    border: 1px solid var(--amy-border);
                    min-width: 0;
                }
                .result-card-label {
                    font-size: 11px;
                    font-weight: 500;
                    color: var(--amy-muted);
                    display: flex;
                    align-items: center;
                    gap: 6px;
                }
                .result-card-label::before {
                    content: '';
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    background: var(--amy-muted);
                }
                .result-card.passed .result-card-label::before { background: var(--amy-success); }
                .result-card.failed .result-card-label::before { background: var(--amy-danger); }
                .result-card.score .result-card-label::before { background: var(--amy-primary); }
                .result-card-val {
                    font-size: 24px;
                    font-weight: 700;
                    line-height: 1.15;
                    font-variant-numeric: tabular-nums;
                    white-space: nowrap;
                }
                .result-card.passed .result-card-val { color: var(--amy-success-text); }
                .result-card.failed .result-card-val { color: var(--amy-danger-text); }
                .result-card.score .result-card-val { color: var(--amy-primary-text); }
                .result-card-sub { font-size: 13px; font-weight: 500; color: var(--amy-muted); }

                .result-section-label, .result-header, .sub-result-title {
                    font-size: 13px;
                    font-weight: 600;
                    margin: 0 0 10px 0;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    color: var(--amy-fg);
                    background: none;
                    border: none;
                    padding: 0;
                }
                .sub-result-title { margin-top: 18px; }
                .tech-badge {
                    padding: 2px 9px;
                    border-radius: 999px;
                    font-size: 11px;
                    font-weight: 600;
                    background: var(--amy-primary-soft);
                    color: var(--amy-primary-text);
                }
                .tech-badge.spring { background: var(--amy-success-soft); color: var(--amy-success-text); }

                .test-columns { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 100%; }
                .test-column-header {
                    font-size: 12px;
                    font-weight: 600;
                    margin-bottom: 8px;
                    display: flex;
                    align-items: center;
                    gap: 6px;
                }
                .test-column-header.passed { color: var(--amy-success-text); }
                .test-column-header.failed { color: var(--amy-danger-text); }

                .terminal-box {
                    border: 1px solid var(--amy-border);
                    border-radius: var(--amy-radius);
                    padding: 12px 14px;
                    background: var(--vscode-terminal-background, var(--amy-bg));
                    color: var(--vscode-terminal-foreground, var(--amy-fg));
                    font-family: var(--amy-mono);
                    font-size: 12px;
                    line-height: 1.6;
                    min-height: 60px;
                    max-height: 240px;
                    overflow: auto;
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                    text-align: left;
                    width: 100%;
                }
                .terminal-box.terminal-empty { color: var(--amy-muted); font-family: var(--amy-font); }
                .terminal-box.passed-box, .terminal-box.failed-box {
                    background: transparent;
                    font-family: var(--amy-font);
                    white-space: normal;
                    padding: 6px;
                    min-height: 48px;
                    max-height: 220px;
                }
                .test-item-row {
                    display: flex;
                    align-items: flex-start;
                    gap: 10px;
                    padding: 8px 10px;
                    border-radius: 8px;
                    font-size: 12.5px;
                    font-weight: 500;
                    line-height: 1.45;
                    color: var(--amy-fg);
                    word-break: normal;
                    overflow-wrap: anywhere;
                }
                .test-item-row + .test-item-row { margin-top: 2px; }
                .test-item-row:hover { background: var(--amy-subtle); }
                .test-item-badge {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 18px;
                    height: 18px;
                    border-radius: 50%;
                    font-weight: 700;
                    font-size: 10px;
                    flex-shrink: 0;
                    margin-top: 1px;
                    color: var(--amy-on-primary);
                }
                .test-item-badge.passed { background: var(--amy-success); }
                .test-item-badge.failed { background: var(--amy-danger); }
                .test-empty { color: var(--amy-muted); padding: 10px; text-align: center; font-size: 12px; }

                .result-footer {
                    display: flex;
                    justify-content: flex-end;
                    margin-top: 20px;
                    padding-top: 16px;
                    border-top: 1px solid var(--amy-border);
                }
                .result-done-btn { padding: 9px 28px; font-size: 13px; box-shadow: none; }

                /* ═══ NARROW PANEL ═══ */
                @media (max-width: 640px) {
                    .result-cards { grid-template-columns: repeat(2, 1fr); }
                    .test-columns { grid-template-columns: 1fr; }
                    .result-modal { padding: 18px 16px; }
                }
                @media (max-width: 520px) {
                    .topbar { padding: 8px 10px; gap: 8px; }
                    .status-strip { padding: 6px 10px; }
                    .content-header { padding: 6px 8px; flex-wrap: wrap; }
                    .tab-segment-group { width: 100%; }
                    .tab-btn { padding: 5px 6px; font-size: 11.5px; white-space: nowrap; flex: 1; justify-content: center; }
                    .tab-long { display: none; }
                    .main-layout { margin: 10px; }
                    .action-bar { grid-template-columns: auto auto minmax(0, 1fr); }
                    .btn-submit { grid-column: 1 / -1; }
                    .res-progress-tag { display: none; }
                    .result-modal-title-group { flex: 1; }
                }
            </style>
        </head>
        <body>
            <!-- MODAL VIEWS -->
            <div id="modal-wrapper" style="${courseInfo.shouldRestore ? "display: none;" : ""}">
                <div id="modal-content">
                    <div id="step1">
                        <img src="${logoUri}" alt="Amypo" class="illustration">
                        <div class="title">${courseInfo.module_name}</div>
                        <div class="subtext">${courseInfo.course_name}</div>
                        ${languagesHtml}
                        ${
													courseInfo.errorMessage
														? `<div class="welcome-error">${courseInfo.errorMessage}</div>`
														: `<div class="buttons">
                            <button class="btn-start" id="start">Start Assessment</button>
                        </div>`
												}
                    </div>

                    <div id="step2" style="display: none;">
                        <div class="guidelines-title">Assessment Guidelines</div>
                        <ul class="guidelines-list">
                            <li><div class="bullet-icon"></div><div>To ensure optimal performance during the test, we recommend using the latest version of Google Chrome (version 60 or above).</div></li>
                            <li><div class="bullet-icon"></div><div>Your computer system must maintain steady and uninterrupted internet connectivity. For a smooth testing experience, both your download and upload speeds should be at least 2 Mbps.</div></li>
                            <li><div class="bullet-icon"></div><div>Confirm that your computer's system clock is accurately set to the (GMT +5:30) Mumbai, Kolkata, Chennai, New Delhi timezone. A mismatch in time can result in test discrepancies.</div></li>
                            <li><div class="bullet-icon"></div><div>Avoid switching tabs during the test. Any such activity can lead to an automatic and premature submission of your test.</div></li>
                            <li><div class="bullet-icon"></div><div>Notifications or pop-ups appearing during the test will be interpreted as tab switches, which may cause your test to close prematurely. It is strongly advised to turn off these distractions before starting.</div></li>
                        </ul>
                        <div class="buttons">
                            <button class="btn-start" id="continue">I Agree & Continue</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- QUESTION FULL UI -->
            <div id="question-ui" style="${courseInfo.shouldRestore ? "display: flex;" : ""}">
                <div id="status-bar" class="status-msg" style="display: none;"></div>
                <div class="topbar">
                    <div class="topbar-left">
                        <div class="brand-mark"><img src="${logoUri}" alt="Amypo" class="logo"></div>
                        <div class="topbar-titles" title="${courseInfo.course_name || ""} / ${courseInfo.module_name || ""}">
                            <div class="topbar-title">${courseInfo.module_name || "Module"}</div>
                            <div class="topbar-sub">${courseInfo.course_name || "Course"}</div>
                        </div>
                    </div>

                    <div class="topbar-right">
                        <div class="timer-pill" id="test-timer-badge" title="Time spent on this assessment">
                            <span class="timer-pulse"></span>
                            <span class="ui-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8.5" r="6"/><polyline points="8 5.5 8 8.5 10.5 10"/><path d="M6 1.5h4"/></svg></span>
                            <span id="test-timer-display">00:00:00</span>
                        </div>

                        <div class="tooltip-container">
                            <button class="avatar-btn" aria-label="Your profile and test details">${userInitials}</button>
                            <div class="tooltip-content">
                                <div class="tooltip-title"><span class="ui-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5" r="3.2"/><path d="M2.5 14.5c0-3 2.5-4.8 5.5-4.8s5.5 1.8 5.5 4.8"/></svg></span> Your profile</div>
                                <div class="tooltip-grid">
                                    <div class="tooltip-row"><span class="k">Name</span><span class="v">${courseInfo.user_name || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Email</span><span class="v">${courseInfo.user_email || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Roll no</span><span class="v">${courseInfo.user_roll_no || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">College</span><span class="v">${courseInfo.user_college || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Department</span><span class="v">${courseInfo.user_department || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Batch / section</span><span class="v">${(courseInfo.user_batch || "-") + " / " + (courseInfo.user_section || "-")}</span></div>
                                </div>
                                <div class="tooltip-title tooltip-title-gap"><span class="ui-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.5"/><line x1="8" y1="7" x2="8" y2="11.5"/><circle cx="8" cy="4.5" r="0.8" fill="currentColor"/></svg></span> Assessment</div>
                                <div class="tooltip-grid">
                                    <div class="tooltip-row"><span class="k">Course</span><span class="v">${courseInfo.course_name || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Topic</span><span class="v">${courseInfo.topic_name || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Module</span><span class="v">${courseInfo.module_name || "N/A"}</span></div>
                                    <div class="tooltip-row"><span class="k">Test type</span><span class="v">${courseInfo.test_type || "Assessment"}</span></div>
                                    <div class="tooltip-row"><span class="k">App version</span><span class="v">v${courseInfo.version ?? "-"}</span></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="status-strip">
                    <span class="status-save" id="status-save">
                        <span class="ui-icon"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5h7a3 3 0 0 0 .4-6 4 4 0 0 0-7.7 1A2.5 2.5 0 0 0 4.5 12.5z"/><polyline points="6 9.5 7.5 11 10 8"/></svg></span>
                        <span id="last-saved-prefix" style="display: none;">Auto-saved </span><span id="last-saved-time">Not saved yet</span>
                    </span>
                    <span class="status-check" id="status-check" style="display: none;">
                        <span>Last check</span>
                        <span class="mini-track"><span class="mini-fill" id="status-check-fill"></span></span>
                        <span class="status-check-val" id="status-check-val">0 / 0</span>
                    </span>
                </div>

                <div class="main-layout">
                    <div class="content-area">
                        <div class="content-header">
                            <div class="tab-segment-group">
                                <button class="tab-btn active" id="tab-q">
                                    <span class="ui-icon" style="margin-right: 5px;">
                                        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                            <path d="M4 2.5h8a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13V4A1.5 1.5 0 0 1 4 2.5z"/>
                                            <line x1="5.5" y1="6" x2="10.5" y2="6"/>
                                            <line x1="5.5" y1="9" x2="10.5" y2="9"/>
                                            <line x1="5.5" y1="12" x2="8.5" y2="12"/>
                                        </svg>
                                    </span> Question
                                </button>
                                <button class="tab-btn" id="tab-src" style="display: none;">
                                    <span class="ui-icon" style="margin-right: 5px;">
                                        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                            <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h5l4 4v8.5A1.5 1.5 0 0 1 12 15H4.5A1.5 1.5 0 0 1 3 13.5v-11z"/>
                                            <polyline points="9.5 1 9.5 5 13.5 5"/>
                                        </svg>
                                    </span> SRS<span class="tab-long">&nbsp;document</span>
                                    <span class="tab-badge tab-long">PDF</span>
                                </button>
                                <button class="tab-btn" id="view-res-btn" title="Your latest Check verify result">
                                    <span class="ui-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="9" width="3" height="5" rx="0.8"/><rect x="6.5" y="5" width="3" height="9" rx="0.8"/><rect x="11" y="2" width="3" height="12" rx="0.8"/></svg></span> Results
                                    <span class="tab-badge tab-badge-result" id="res-tab-badge" style="display: none;"></span>
                                </button>
                            </div>
                        </div>

                        <div id="content-container" style="flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; position: relative;">
                            <!-- Loader -->
                            <div class="loader-container" id="loader" style="padding: 24px;">
                                <div class="spinner"></div>
                                <div>Loading your question…</div>
                            </div>

                            <!-- Error -->
                            <div id="error-view" class="error-view">
                                <h2 id="error-msg">Failed to load test.</h2>
                            </div>

                            <!-- Content -->
                            <div id="data-view" style="display: none; flex: 1; min-height: 0; flex-direction: column; overflow: hidden;">
                                <div id="q-content" style="flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 20px; user-select: none; -webkit-user-select: none;">
                                    <div class="q-header-row">
                                        <div class="q-title" id="q-title">Loading Question...</div>
                                        <div class="q-header-actions">
                                            <div class="marks-badge" id="q-marks-badge" style="display: none;">
                                                <span id="q-marks-val">0</span> marks
                                            </div>
                                            <div class="tooltip-container howto-container">
                                                <button class="help-btn" id="howto" aria-label="How to complete this assessment">
                                                    <span class="ui-icon"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="2.5 4 4 5.5 6.5 3"/><polyline points="2.5 9 4 10.5 6.5 8"/><line x1="8.5" y1="4.5" x2="13.5" y2="4.5"/><line x1="8.5" y1="9.5" x2="13.5" y2="9.5"/><line x1="8.5" y1="13" x2="13.5" y2="13"/></svg></span>
                                                    <span class="help-count" id="howto-count">0/4</span>
                                                </button>
                                                <div class="tooltip-content howto-popover" role="tooltip">
                                                    <div class="tooltip-title">How to complete</div>
                                                    <ol class="howto-list">
                                                        <li class="howto-step" id="howto-1"><span class="howto-dot"></span><span>Read the question and SRS document</span></li>
                                                        <li class="howto-step" id="howto-2"><span class="howto-dot"></span><span>Build it in the editor. Your work auto-saves.</span></li>
                                                        <li class="howto-step" id="howto-3"><span class="howto-dot"></span><span>Run Check verify until all tests pass</span></li>
                                                        <li class="howto-step" id="howto-4"><span class="howto-dot"></span><span>Final submit when you're done</span></li>
                                                    </ol>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="q-meta">
                                        ${languageChips}
                                        <span class="q-meta-chip" id="q-testcount" style="display: none;">
                                            <span class="ui-icon"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="2.5 4 4 5.5 6.5 3"/><polyline points="2.5 9 4 10.5 6.5 8"/><line x1="8.5" y1="4.5" x2="13.5" y2="4.5"/><line x1="8.5" y1="9.5" x2="13.5" y2="9.5"/></svg></span>
                                            <span id="q-testcount-val">0</span> test cases
                                        </span>
                                    </div>
                                    <div class="q-description" id="q-desc"></div>
                                </div>
                            </div>

                            <!-- SRC View -->
                            <div id="src-view" style="flex: 1; min-height: 0; display: none; flex-direction: column; position: relative; overflow: hidden;" oncontextmenu="return false;">
                                <div class="srs-toolbar" id="srs-toolbar-bar" style="display: none;">
                                    <div class="srs-toolbar-group">
                                        <button class="srs-btn" id="srs-zoom-out" title="Zoom out"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="8" x2="13" y2="8"/></svg></button>
                                        <span class="srs-zoom-val" id="srs-zoom-val">100%</span>
                                        <button class="srs-btn" id="srs-zoom-in" title="Zoom in"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="8" x2="13" y2="8"/><line x1="8" y1="3" x2="8" y2="13"/></svg></button>
                                    </div>
                                    <div class="srs-toolbar-group">
                                        <input type="text" class="srs-search-input" id="srs-search-input" placeholder="Find in document…" />
                                        <span class="srs-search-results" id="srs-search-results">0 matches</span>
                                        <button class="srs-btn" id="srs-search-prev" title="Previous match"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 10 8 6 12 10"/></svg></button>
                                        <button class="srs-btn" id="srs-search-next" title="Next match"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 6 8 10 12 6"/></svg></button>
                                    </div>
                                </div>
                                <div id="src-loader" style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--vscode-descriptionForeground); position: absolute; inset: 0; background: var(--vscode-editor-background); z-index: 10;">
                                    <div class="spinner"></div>
                                    <div>Loading SRS document…</div>
                                </div>
                                <div id="pdf-container" style="flex: 1; min-height: 0; overflow-y: auto; overflow-x: auto; padding: 16px; background: var(--vscode-editor-background); display: none; flex-direction: column;"></div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Action Bar -->
                <div class="action-bar">
                    <button class="btn-icon" id="save-btn" title="Save now (your work also auto-saves)" aria-label="Save now">
                        <div class="btn-spinner" id="save-spinner"></div>
                        <span class="ui-icon"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 14H3.5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 3.5 2H10l3.5 3.5v7a1.5 1.5 0 0 1-1.5 1.5z"/><polyline points="9.5 2 9.5 5.5 4.5 5.5"/><polyline points="4.5 14 4.5 9.5 11.5 9.5 11.5 14"/></svg></span>
                        <span>Save</span>
                    </button>
                    <button class="btn-icon" id="pull-btn" title="Pull your latest saved code" aria-label="Pull your latest saved code">
                        <div class="btn-spinner" id="pull-spinner"></div>
                        <span class="ui-icon"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v9"/><polyline points="4.5 7.5 8 11 11.5 7.5"/><path d="M2.5 13.5h11"/></svg></span>
                        <span>Pull</span>
                        <span class="sr-only" id="pull-status-label">Sync code</span>
                    </button>
                    <button class="btn-verify" id="verify-btn" title="Run the test cases on your code">
                        <span class="ui-icon"><svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><polygon points="4 2.5 13 8 4 13.5 4 2.5"/></svg></span>
                        <span>Check verify</span>
                    </button>
                    <button class="btn-submit" id="submit-btn" title="Submit your assessment for grading">
                        <div class="btn-spinner" id="submit-spinner"></div>
                        <span class="ui-icon"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 1.5l-6 13-2.5-5.5L.5 6.5l14-5z"/><line x1="6" y1="9" x2="14.5" y2="1.5"/></svg></span>
                        <span>Final submit</span>
                    </button>
                </div>

                <!-- Final submit confirmation -->
                <div id="confirm-overlay" class="confirm-overlay" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
                    <div class="confirm-card">
                        <div class="confirm-icon" id="confirm-icon"><span class="ui-icon"><svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 1.5l-6 13-2.5-5.5L.5 6.5l14-5z"/><line x1="6" y1="9" x2="14.5" y2="1.5"/></svg></span></div>
                        <div class="confirm-title" id="confirm-title">Submit your assessment?</div>
                        <div class="confirm-text" id="confirm-text">You can't change your code after you submit.</div>
                        <div class="confirm-actions">
                            <button class="btn-ghost" id="confirm-cancel">Keep working</button>
                            <button class="btn-confirm" id="confirm-ok">Submit</button>
                        </div>
                    </div>
                </div>

                <!-- Verification Progress -->
                <div id="verify-overlay" class="verify-overlay" role="alertdialog" aria-live="polite" aria-busy="true">
                    <div class="verify-modal">
                        <div class="verify-title">Checking your code</div>
                        <div class="verify-sub">This usually takes under a minute. Please keep this window open.</div>
                        <ol class="verify-steps">
                            <li class="verify-step" id="vstep-1"><span class="step-dot"></span><span>Preparing test cases</span></li>
                            <li class="verify-step" id="vstep-2"><span class="step-dot"></span><span>Running tests and scoring</span></li>
                        </ol>
                    </div>
                </div>

                <!-- Test Result Modal -->
                <div id="result-overlay" class="result-overlay">
                    <div class="result-modal">
                        <!-- Modern Non-Colliding Modal Header -->
                        <div class="result-modal-header">
                            <div class="result-modal-title-group">
                                <div class="result-modal-icon-badge" id="res-icon-badge">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="3" y="12" width="4" height="9" rx="1"/>
                                        <rect x="10" y="6" width="4" height="15" rx="1"/>
                                        <rect x="17" y="2" width="4" height="19" rx="1"/>
                                    </svg>
                                </div>
                                <div class="result-modal-title-text">
                                    <div class="result-modal-title" id="res-title">Test results</div>
                                    <div class="result-modal-subtitle" id="res-subtitle">Here is how your code did against the test cases.</div>
                                </div>
                            </div>
                            <div class="result-modal-header-actions">
                                <span class="res-progress-tag" id="res-progress-pct">0% Passed</span>
                                <div class="result-close" id="result-close" title="Close dialog" aria-label="Close">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                        <line x1="3" y1="3" x2="13" y2="13"/>
                                        <line x1="13" y1="3" x2="3" y2="13"/>
                                    </svg>
                                </div>
                            </div>
                        </div>

                        <div class="res-progress-track">
                            <div class="res-progress-fill" id="res-progress-fill" style="width: 0%;"></div>
                        </div>
                        <div class="result-cards">
                            <div class="result-card total">
                                <span class="result-card-label">Total</span>
                                <span class="result-card-val" id="res-total">0</span>
                            </div>
                            <div class="result-card passed">
                                <span class="result-card-label">Passed</span>
                                <span class="result-card-val" id="res-passed">0</span>
                            </div>
                            <div class="result-card failed">
                                <span class="result-card-label">Failed</span>
                                <span class="result-card-val" id="res-failed">0</span>
                            </div>
                            <div class="result-card score">
                                <span class="result-card-label">Score</span>
                                <span class="result-card-val"><span id="res-score">0.00</span> <span class="result-card-sub" id="res-score-max"></span></span>
                            </div>
                        </div>

                        <div id="res-test-cases-section" style="display: none; margin-bottom: 25px; width: 100%;">
                            <div class="test-columns">
                                <div style="min-width: 0;">
                                    <div class="test-column-header passed">Passed</div>
                                    <div class="terminal-box passed-box" id="res-passed-tests">None</div>
                                </div>
                                <div style="min-width: 0;">
                                    <div class="test-column-header failed">Failed</div>
                                    <div class="terminal-box failed-box" id="res-failed-tests">None</div>
                                </div>
                            </div>
                        </div>

                        <!-- FULLSTACK BREAKDOWN -->
                        <div id="res-fs-cases-section" style="display: none; margin-bottom: 25px; width: 100%;">
                            <h4 class="sub-result-title"><span class="tech-badge spring">Spring Boot</span> Test Results</h4>
                            <div class="test-columns" style="margin-bottom: 14px;">
                                <div style="min-width: 0;">
                                    <div class="test-column-header passed">Passed</div>
                                    <div class="terminal-box passed-box" id="res-fs-spring-passed">None</div>
                                </div>
                                <div style="min-width: 0;">
                                    <div class="test-column-header failed">Failed</div>
                                    <div class="terminal-box failed-box" id="res-fs-spring-failed">None</div>
                                </div>
                            </div>

                            <h4 class="sub-result-title"><span class="tech-badge react">React</span> Test Results</h4>
                            <div class="test-columns" style="margin-bottom: 14px;">
                                <div style="min-width: 0;">
                                    <div class="test-column-header passed">Passed</div>
                                    <div class="terminal-box passed-box" id="res-fs-react-passed">None</div>
                                </div>
                                <div style="min-width: 0;">
                                    <div class="test-column-header failed">Failed</div>
                                    <div class="terminal-box failed-box" id="res-fs-react-failed">None</div>
                                </div>
                            </div>

                            <div class="result-header">
                                <span class="ui-icon" style="margin-right: 6px; display: inline-flex;">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/>
                                        <polyline points="4.5 6 7 8 4.5 10"/>
                                        <line x1="8.5" y1="10" x2="11.5" y2="10"/>
                                    </svg>
                                </span>
                                <span>Spring Boot Terminal Output</span>
                            </div>
                            <div class="terminal-box" id="res-fs-spring-terminal" style="max-height: 180px; overflow-y: auto;"></div>

                            <div class="result-header" style="margin-top: 14px;">
                                <span class="ui-icon" style="margin-right: 6px; display: inline-flex;">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/>
                                        <polyline points="4.5 6 7 8 4.5 10"/>
                                        <line x1="8.5" y1="10" x2="11.5" y2="10"/>
                                    </svg>
                                </span>
                                <span>React Terminal Output</span>
                            </div>
                            <div class="terminal-box" id="res-fs-react-terminal" style="max-height: 180px; overflow-y: auto;"></div>
                        </div>

                        <!-- STANDARD FALLBACK -->
                        <div id="standard-terminal-section" style="display: block;">
                            <div class="result-header">
                                <span class="ui-icon" style="margin-right: 6px;">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/>
                                        <polyline points="4.5 6 7 8 4.5 10"/>
                                        <line x1="8.5" y1="10" x2="11.5" y2="10"/>
                                    </svg>
                                </span>
                                <span>Details</span>
                            </div>
                            <div class="terminal-box" id="res-terminal">No output from Terminal</div>
                        </div>

                        <!-- FOOTER ACTION -->
                        <div class="result-footer">
                            <button class="result-done-btn" id="result-footer-close">
                                <span>Back to my code</span>
                            </button>
                        </div>
                    </div>
                </div>

            </div>
            <!-- Project initialisation popup loader -->
            <div id="init-overlay" role="alertdialog" aria-live="polite" aria-busy="true">
                <div class="init-card">
                    <div class="spinner"></div>
                    <div class="init-title">Initialising project…</div>
                    <div class="init-sub" id="init-step">Please wait, setting up your workspace</div>
                </div>
            </div>
            <script nonce="${nonce}">
                let vInterval = null;
                let expectedTestCount = 0;
                let totalQuestionMark = 0;
                let currentQData = null;
                let lastResult = null; // { passed, total, pct } from the latest Check verify

                // "How to complete": steps before n are done, step n is current
                function setHowto(n) {
                    for (let i = 1; i <= 4; i++) {
                        const step = document.getElementById('howto-' + i);
                        if (step) step.className = 'howto-step' + (i < n ? ' done' : i === n ? ' current' : '');
                    }
                    const done = Math.min(n - 1, 4);
                    const count = document.getElementById('howto-count');
                    if (count) count.innerText = done + '/4';
                    const btn = document.getElementById('howto');
                    if (btn) btn.classList.toggle('complete', done === 4);
                }
                let howtoStage = 1;
                function advanceHowto(n) {
                    if (n > howtoStage) { howtoStage = n; setHowto(n); }
                }
                const storageUrl = "${courseInfo.storageUrl || ""}";
                const vscode = acquireVsCodeApi();

                // 🔒 Block copying of the question content (selection, copy/cut, drag, right-click, shortcuts)
                (function blockQuestionCopy() {
                    const isEditable = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
                    const inQuestion = (el) => !!el && !!el.closest && !!el.closest('#q-content');
                    const questionSelected = () => {
                        const sel = window.getSelection();
                        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { return false; }
                        const node = sel.getRangeAt(0).commonAncestorContainer;
                        const el = node.nodeType === 1 ? node : node.parentElement;
                        return inQuestion(el);
                    };
                    ['copy', 'cut'].forEach(ev => document.addEventListener(ev, (e) => {
                        if (isEditable(e.target) && !inQuestion(e.target)) { return; }
                        e.preventDefault();
                        if (e.clipboardData) { e.clipboardData.setData('text/plain', ''); }
                    }, true));
                    ['selectstart', 'dragstart', 'contextmenu'].forEach(ev => document.addEventListener(ev, (e) => {
                        if (inQuestion(e.target)) { e.preventDefault(); }
                    }, true));
                    document.addEventListener('keydown', (e) => {
                        if (!(e.ctrlKey || e.metaKey)) { return; }
                        const key = (e.key || '').toLowerCase();
                        if (!['c', 'x', 'a', 'insert'].includes(key)) { return; }
                        if (isEditable(e.target) && !inQuestion(e.target)) { return; }
                        e.preventDefault();
                        e.stopPropagation();
                        if (key === 'a' || questionSelected()) {
                            const sel = window.getSelection();
                            if (sel) { sel.removeAllRanges(); }
                        }
                    }, true);
                })();

                // Live Timer Logic
                let timerElapsedSeconds = 0;
                let timerIntervalId = null;

                function initAssessmentTimer(startSec = 0) {
                    timerElapsedSeconds = startSec;
                    if (timerIntervalId) clearInterval(timerIntervalId);
                    updateTimerUI();
                    timerIntervalId = setInterval(() => {
                        timerElapsedSeconds++;
                        updateTimerUI();
                    }, 1000);
                }

                function updateTimerUI() {
                    const el = document.getElementById('test-timer-display');
                    if (!el) return;
                    const h = String(Math.floor(timerElapsedSeconds / 3600)).padStart(2, '0');
                    const m = String(Math.floor((timerElapsedSeconds % 3600) / 60)).padStart(2, '0');
                    const s = String(timerElapsedSeconds % 60).padStart(2, '0');
                    el.innerText = h + ':' + m + ':' + s;
                }

                // Cloud Sync Indicator
                function setSyncStatus(state, label) {
                    const dot = document.getElementById('sync-dot');
                    const lbl = document.getElementById('sync-label');
                    if (dot) dot.className = 'sync-indicator ' + state;
                    if (lbl && label) lbl.innerText = label;
                }

                // Toast Notification Controller (Top-Right Floating Notification)
                let statusNotificationTimeout = null;
                function showNotification(text, type, duration) {
                    const status = document.getElementById('status-bar');
                    if (!status) return;
                    if (statusNotificationTimeout) {
                        clearTimeout(statusNotificationTimeout);
                        statusNotificationTimeout = null;
                    }
                    const notifyType = type || 'info';
                    status.className = 'status-msg ' + notifyType + ' show';
                    status.innerHTML = '<span>' + text + '</span><span class="status-close-btn" title="Dismiss">&times;</span>';
                    status.style.setProperty('display', 'inline-flex', 'important');

                    status.onclick = () => {
                        hideNotification();
                    };

                    const autoCloseMs = duration || (notifyType === 'error' ? 5000 : 3500);
                    statusNotificationTimeout = setTimeout(() => {
                        hideNotification();
                    }, autoCloseMs);
                }

                function hideNotification() {
                    const status = document.getElementById('status-bar');
                    if (!status) return;
                    if (statusNotificationTimeout) {
                        clearTimeout(statusNotificationTimeout);
                        statusNotificationTimeout = null;
                    }
                    status.classList.remove('show');
                    status.classList.remove('success');
                    status.classList.remove('error');
                    status.classList.remove('info');
                    status.style.setProperty('display', 'none', 'important');
                    status.innerHTML = '';
                }

                function switchTab(tab) {
                    const tabQ = document.getElementById('tab-q');
                    const tabSrc = document.getElementById('tab-src');
                    const viewQ = document.getElementById('data-view');
                    const viewSrc = document.getElementById('src-view');
                    const pdfContainer = document.getElementById('pdf-container');

                    if (tab === 'Q') {
                        tabQ.classList.add('active');
                        tabSrc.classList.remove('active');
                        viewQ.style.display = 'flex';
                        viewSrc.style.display = 'none';
                    } else if (tab === 'SRC') {
                        tabQ.classList.remove('active');
                        tabSrc.classList.add('active');
                        viewQ.style.display = 'none';
                        viewSrc.style.display = 'flex';

                        // CACHE CHECK: If PDF is already rendered in DOM, show instantly and return
                        if (pdfContainer && pdfContainer.children.length > 0) {
                            const srcLoader = document.getElementById('src-loader');
                            if (srcLoader) srcLoader.style.display = 'none';
                            pdfContainer.style.display = 'flex';
                            const srsBar = document.getElementById('srs-toolbar-bar');
                            if (srsBar) srsBar.style.display = 'flex';
                            return;
                        }

                        let hasSrs = false;
                        if (currentQData && currentQData.testcases) {
                            try {
                                const tc = typeof currentQData.testcases === 'string'
                                    ? JSON.parse(currentQData.testcases)
                                    : currentQData.testcases;

                                if (tc.src && tc.src.length > 0 && tc.path) {
                                    hasSrs = true;
                                    const pdfFile = tc.src[0];
                                    let pdfPath = tc.path;

                                    const origin = storageUrl.split('/').slice(0, 3).join('/');
                                    const pathSegments = pdfPath.split('/').filter(Boolean);
                                    if (pathSegments.length > 0 && pathSegments[0] === 'storage') {
                                        pathSegments.shift();
                                    }
                                    const fullUrl = origin + '/storage/' + pathSegments.join('/') + '/' + pdfFile;

                                    console.log('[Amypo] Requesting PDF from extension host:', fullUrl);

                                    // Show the loader and hide the iframe initially
                                    const srcLoader = document.getElementById('src-loader');
                                    if (srcLoader) {
                                        srcLoader.style.display = 'flex';
                                        const loaderText = srcLoader.querySelector('div:nth-child(2)');
                                        if (loaderText) {
                                            loaderText.innerText = 'Loading SRS document...';
                                            loaderText.style.color = 'var(--vscode-descriptionForeground)';
                                        }
                                        const spinner = srcLoader.querySelector('.spinner');
                                        if (spinner) {
                                            spinner.style.display = 'block';
                                        }
                                    }
                                    if (pdfContainer) {
                                        pdfContainer.style.display = 'none';
                                        pdfContainer.innerHTML = '';
                                    }
                                    const srsBar = document.getElementById('srs-toolbar-bar');
                                    if (srsBar) srsBar.style.display = 'none';
                                    const sSearch = document.getElementById('srs-search-input');
                                    if (sSearch) sSearch.value = '';
                                    const sResults = document.getElementById('srs-search-results');
                                    if (sResults) sResults.innerText = '0 matches';

                                    // Send message to extension host to download PDF and convert to base64
                                    vscode.postMessage({ command: 'fetchPdf', url: fullUrl });
                                }
                            } catch (e) {
                                console.error('[Amypo] Error parsing testcases for PDF:', e);
                            }
                        }

                        if (!hasSrs) {
                            const srcLoader = document.getElementById('src-loader');
                            if (srcLoader) {
                                srcLoader.style.display = 'flex';
                                const loaderText = srcLoader.querySelector('div:nth-child(2)');
                                if (loaderText) {
                                    loaderText.innerText = 'SRS document is not available for this project.';
                                    loaderText.style.color = 'var(--vscode-descriptionForeground)';
                                }
                                const spinner = srcLoader.querySelector('.spinner');
                                if (spinner) {
                                    spinner.style.display = 'none';
                                }
                            }
                            const srsBar = document.getElementById('srs-toolbar-bar');
                            if (srsBar) srsBar.style.display = 'none';
                            if (pdfContainer) {
                                pdfContainer.style.display = 'none';
                                pdfContainer.innerHTML = '';
                            }
                        }
                    }
                }

                const tqBtn = document.getElementById('tab-q');
                if (tqBtn) tqBtn.onclick = () => switchTab('Q');
                const tsBtn = document.getElementById('tab-src');
                if (tsBtn) tsBtn.onclick = () => switchTab('SRC');

                const resOverlay = document.getElementById('result-overlay');
                const resClose = document.getElementById('result-close');
                if (resClose) {
                    resClose.onclick = () => { if(resOverlay) resOverlay.style.display = 'none'; };
                }
                const resFooterClose = document.getElementById('result-footer-close');
                if (resFooterClose) {
                    resFooterClose.onclick = () => { if(resOverlay) resOverlay.style.display = 'none'; };
                }
                if (resOverlay) {
                    resOverlay.onclick = (e) => {
                        if (e.target === resOverlay) resOverlay.style.display = 'none';
                    };
                }

                const viewResBtn = document.getElementById('view-res-btn');
                if (viewResBtn) {
                    viewResBtn.onclick = () => {
                        if (!lastResult) {
                            showNotification('Run Check verify to see your results.', 'info', 3500);
                            return;
                        }
                        if (resOverlay) resOverlay.style.display = 'flex';
                    };
                }

                const startBtn = document.getElementById('start');
                if (startBtn) {
                    startBtn.onclick = () => {
                        document.getElementById('step1').style.display = 'none';
                        document.getElementById('step2').style.display = 'block';
                    };
                }

                const continueBtn = document.getElementById('continue');
                if (continueBtn) {
                    continueBtn.onclick = () => {
                        vscode.postMessage({ command: 'startTest' });
                    };
                }

                const reloadBtn = document.getElementById('reload-btn');
                if (reloadBtn) {
                    reloadBtn.onclick = () => {
                        vscode.postMessage({ command: 'reload' });
                    };
                }

                const saveBtn = document.getElementById('save-btn');
                if (saveBtn) {
                    saveBtn.onclick = () => {
                        console.log('[Amypo] Clicked Save');
                        showNotification('Saving changes to cloud...', 'info', 4000);
                        setSyncStatus('syncing', 'Syncing...');
                        saveBtn.disabled = true;
                        document.getElementById('save-spinner').style.display = 'block';

                        vscode.postMessage({ command: 'save' });
                    };
                }

                const verifyBtn = document.getElementById('verify-btn');
                if (verifyBtn) {
                    verifyBtn.onclick = () => {
                        console.log('[Amypo] Clicked Check Verify');
                        verifyBtn.disabled = true;

                        const vOverlay = document.getElementById('verify-overlay');
                        if(vOverlay) vOverlay.style.display = 'flex';

                        // Step 1 while test cases download; step 2 until the result arrives
                        const setStep = (n) => {
                            for (let i = 1; i <= 2; i++) {
                                const step = document.getElementById('vstep-' + i);
                                if (step) step.className = 'verify-step' + (i < n ? ' done' : i === n ? ' current' : '');
                            }
                        };
                        setStep(1);
                        if (vInterval) clearTimeout(vInterval);
                        vInterval = setTimeout(() => setStep(2), 2500);

                        vscode.postMessage({ command: 'verify' });
                    };
                }

                const submitBtn = document.getElementById('submit-btn');
                const confirmOverlay = document.getElementById('confirm-overlay');
                const closeConfirm = () => { if (confirmOverlay) confirmOverlay.classList.remove('visible'); };
                if (submitBtn) {
                    submitBtn.onclick = () => {
                        const text = document.getElementById('confirm-text');
                        const icon = document.getElementById('confirm-icon');
                        const allPassed = lastResult && lastResult.pct === 100;
                        if (text) {
                            if (!lastResult) {
                                text.innerText = "You haven't run Check verify yet. You can't change your code after you submit.";
                            } else if (!allPassed) {
                                text.innerText = 'Only ' + lastResult.passed + ' of ' + lastResult.total + " tests pass right now. You can't change your code after you submit.";
                            } else {
                                text.innerText = "All tests pass. You can't change your code after you submit.";
                            }
                        }
                        if (icon) icon.className = 'confirm-icon' + (allPassed ? '' : ' warn');
                        if (confirmOverlay) confirmOverlay.classList.add('visible');
                        const cancel = document.getElementById('confirm-cancel');
                        if (cancel) cancel.focus();
                    };
                }
                const confirmCancel = document.getElementById('confirm-cancel');
                if (confirmCancel) confirmCancel.onclick = closeConfirm;
                if (confirmOverlay) {
                    confirmOverlay.onclick = (e) => { if (e.target === confirmOverlay) closeConfirm(); };
                }
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') closeConfirm();
                });
                const confirmOk = document.getElementById('confirm-ok');
                if (confirmOk && submitBtn) {
                    confirmOk.onclick = () => {
                        closeConfirm();
                        console.log('[Amypo] Clicked Final Submit');
                        showNotification('Submitting your assessment…', 'info', 5000);
                        submitBtn.disabled = true;
                        document.getElementById('submit-spinner').style.display = 'block';
                        vscode.postMessage({ command: 'submit' });
                    };
                }

                const pullBtn = document.getElementById('pull-btn');
                if (pullBtn) {
                    pullBtn.onclick = () => {
                        console.log('[Amypo] Clicked Pull');
                        showNotification('Pulling latest code from cloud...', 'info', 4000);
                        setSyncStatus('syncing', 'Pulling...');
                        const pullLbl = document.getElementById('pull-status-label');
                        if (pullLbl) pullLbl.innerText = 'Pulling...';
                        pullBtn.disabled = true;
                        const spinner = document.getElementById('pull-spinner');
                        if (spinner) spinner.style.display = 'block';

                        vscode.postMessage({ command: 'pull' });
                    };
                }

                let lastSavedTimestamp = null;
                function updateRelativeTime() {
                    if (!lastSavedTimestamp) return;
                    const el = document.getElementById('last-saved-time');
                    if (!el) return;
                    const prefix = document.getElementById('last-saved-prefix');
                    if (prefix) prefix.style.display = 'inline';
                    const saveStatus = document.getElementById('status-save');
                    if (saveStatus) saveStatus.classList.add('saved');

                    const diff = Math.floor((Date.now() - lastSavedTimestamp) / 1000);
                    if (diff < 5) el.innerText = 'just now';
                    else if (diff < 60) el.innerText = diff + 's ago';
                    else if (diff < 3600) el.innerText = Math.floor(diff / 60) + 'm ago';
                    else el.innerText = Math.floor(diff / 3600) + 'h ago';
                }
                setInterval(updateRelativeTime, 10000);

                setHowto(1);

                // Start live timer if already restoring
                if (${courseInfo.shouldRestore ? "true" : "false"}) {
                    initAssessmentTimer(0);
                }

                window.addEventListener('message', event => {
                    const message = event.data;
                    const wrapper = document.getElementById('modal-wrapper');
                    const qUi = document.getElementById('question-ui');

                    if (message.state === 'initProgress') {
                        const overlay = document.getElementById('init-overlay');
                        const step = document.getElementById('init-step');
                        if (overlay) {
                            overlay.classList.toggle('visible', !!message.show);
                        }
                        if (step && message.message) {
                            step.innerText = message.message;
                        }
                        return;
                    }

                    if (message.command === 'pdfData') {
                        const base64 = message.data;
                        const bin = atob(base64);
                        const len = bin.length;
                        const arr = new Uint8Array(len);
                        for (let i = 0; i < len; i++) {
                            arr[i] = bin.charCodeAt(i);
                        }

                        const container = document.getElementById('pdf-container');
                        if (container) {
                            container.innerHTML = '';
                        }

                        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';

                        const loadingTask = pdfjsLib.getDocument({ data: arr });
                        loadingTask.promise.then(function(pdf) {
                            console.log('[Amypo] PDF loaded, pages:', pdf.numPages);

                            let renderedCount = 0;
                            const totalPages = pdf.numPages;

                            // Text Indexing and Context mapping
                            const pdfTextContent = [];
                            for (let i = 0; i < totalPages; i++) {
                                pdfTextContent.push(null);
                            }

                            // Initialize canvases
                            const canvases = [];
                            for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
                                // Create page wrapper
                                const wrapper = document.createElement('div');
                                wrapper.className = 'pdf-page-wrapper';
                                wrapper.style.position = 'relative';
                                wrapper.style.margin = '0 auto 20px auto';
                                wrapper.style.boxShadow = 'var(--amy-shadow)';
                                wrapper.style.borderRadius = '4px';
                                wrapper.style.width = '100%';
                                wrapper.style.maxWidth = 'none'; // Essential: remove maxWidth to allow zoom past 100%
                                wrapper.style.background = 'var(--amy-paper)';
                                wrapper.style.transition = 'outline 0.3s ease';

                                // Create page render canvas
                                const canvas = document.createElement('canvas');
                                canvas.style.display = 'block';
                                canvas.style.width = '100%';
                                canvas.style.height = 'auto';
                                wrapper.appendChild(canvas);

                                // Create highlight overlay canvas
                                const hlCanvas = document.createElement('canvas');
                                hlCanvas.style.position = 'absolute';
                                hlCanvas.style.top = '0';
                                hlCanvas.style.left = '0';
                                hlCanvas.style.width = '100%';
                                hlCanvas.style.height = '100%';
                                hlCanvas.style.pointerEvents = 'none';
                                wrapper.appendChild(hlCanvas);

                                if (container) container.appendChild(wrapper);
                                canvases.push({ pageNum, wrapper, canvas, hlCanvas, viewport: null });

                                // Fetch text context asynchronously for indexing
                                pdf.getPage(pageNum).then(function(page) {
                                    page.getTextContent().then(function(textContent) {
                                        pdfTextContent[pageNum - 1] = textContent;
                                    });
                                });
                            }

                            // Zoom Controls Logic
                            let currentZoom = 1.0;
                            const zoomValEl = document.getElementById('srs-zoom-val');
                            if (zoomValEl) zoomValEl.innerText = '100%';

                            function updateZoom(delta) {
                                currentZoom = Math.min(Math.max(currentZoom + delta, 0.5), 2.5);
                                if (zoomValEl) {
                                    zoomValEl.innerText = Math.round(currentZoom * 100) + '%';
                                }
                                canvases.forEach(item => {
                                    item.wrapper.style.width = (currentZoom * 100) + '%';
                                });
                            }

                            document.getElementById('srs-zoom-out').onclick = () => updateZoom(-0.1);
                            document.getElementById('srs-zoom-in').onclick = () => updateZoom(0.1);

                            // Find / Search Logic
                            let searchMatches = [];
                            let currentMatchIndex = -1;

                            const searchInput = document.getElementById('srs-search-input');
                            const searchResults = document.getElementById('srs-search-results');
                            const searchPrev = document.getElementById('srs-search-prev');
                            const searchNext = document.getElementById('srs-search-next');

                            function runSearch() {
                                const query = searchInput.value.trim().toLowerCase();
                                searchMatches = [];
                                currentMatchIndex = -1;

                                if (!query) {
                                    searchResults.innerText = '0 matches';
                                    drawHighlights();
                                    return;
                                }

                                pdfTextContent.forEach((textContent, pageIdx) => {
                                    if (!textContent) return;
                                    textContent.items.forEach(textItem => {
                                        const str = textItem.str.toLowerCase();
                                        let pos = str.indexOf(query);
                                        while (pos !== -1) {
                                            searchMatches.push({
                                                pageNum: pageIdx + 1,
                                                pageIdx: pageIdx,
                                                textItem: textItem,
                                                charPos: pos
                                            });
                                            pos = str.indexOf(query, pos + 1);
                                        }
                                    });
                                });

                                if (searchMatches.length > 0) {
                                    currentMatchIndex = 0;
                                    updateSearchDisplay();
                                    drawHighlights();
                                    navigateToMatch();
                                } else {
                                    searchResults.innerText = '0 matches';
                                    drawHighlights();
                                }
                            }

                            const tokenColor = (name) => getComputedStyle(document.body).getPropertyValue(name).trim();
                            function drawHighlights() {
                                const query = searchInput.value.trim().toLowerCase();
                                canvases.forEach(item => {
                                    const ctx = item.hlCanvas.getContext('2d');
                                    ctx.clearRect(0, 0, item.hlCanvas.width, item.hlCanvas.height);
                                });

                                if (searchMatches.length === 0 || !query) return;

                                searchMatches.forEach((match, idx) => {
                                    const canvasItem = canvases[match.pageIdx];
                                    const ctx = canvasItem.hlCanvas.getContext('2d');
                                    const viewport = canvasItem.viewport;
                                    if (!viewport) return;

                                    const tx = match.textItem.transform;
                                    const x = tx[4];
                                    const y = tx[5];
                                    const totalWidth = match.textItem.width;
                                    const totalLen = match.textItem.str.length || 1;

                                    // Linear interpolation of the substring position within the textItem
                                    const charWidth = totalWidth / totalLen;
                                    const subX = x + (match.charPos * charWidth);
                                    const subWidth = query.length * charWidth;

                                    const itemHeight = match.textItem.height || Math.abs(tx[3] || 12);

                                    const [vx, vy] = viewport.convertToViewportPoint(subX, y);
                                    const [vxEnd, vyEnd] = viewport.convertToViewportPoint(subX + subWidth, y + itemHeight);

                                    const rectX = vx;
                                    const rectY = vyEnd;
                                    const rectW = Math.abs(vxEnd - vx);
                                    const rectH = Math.abs(vy - vyEnd);

                                    if (idx === currentMatchIndex) {
                                        ctx.fillStyle = tokenColor('--amy-highlight-active');
                                        ctx.fillRect(rectX, rectY, rectW, rectH);
                                        ctx.strokeStyle = tokenColor('--amy-highlight-active-border');
                                        ctx.lineWidth = 1.5;
                                        ctx.strokeRect(rectX, rectY, rectW, rectH);
                                    } else {
                                        ctx.fillStyle = tokenColor('--amy-highlight');
                                        ctx.fillRect(rectX, rectY, rectW, rectH);
                                        ctx.strokeStyle = tokenColor('--amy-highlight-border');
                                        ctx.lineWidth = 1;
                                        ctx.strokeRect(rectX, rectY, rectW, rectH);
                                    }
                                });
                            }

                            function updateSearchDisplay() {
                                searchResults.innerText = (currentMatchIndex + 1) + ' of ' + searchMatches.length;
                            }

                            function navigateToMatch() {
                                if (currentMatchIndex < 0 || currentMatchIndex >= searchMatches.length) return;
                                const match = searchMatches[currentMatchIndex];
                                const targetWrapper = canvases[match.pageIdx]?.wrapper;
                                if (targetWrapper) {
                                    targetWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    targetWrapper.style.outline = '4px solid var(--amy-focus)';
                                    setTimeout(() => {
                                        targetWrapper.style.outline = 'none';
                                    }, 1500);
                                }
                            }

                            searchInput.oninput = () => runSearch();
                            searchInput.onkeydown = (e) => {
                                if (e.key === 'Enter') {
                                    if (searchMatches.length > 0) {
                                        currentMatchIndex = (currentMatchIndex + 1) % searchMatches.length;
                                        updateSearchDisplay();
                                        drawHighlights();
                                        navigateToMatch();
                                    }
                                }
                            };

                            searchNext.onclick = () => {
                                if (searchMatches.length > 0) {
                                    currentMatchIndex = (currentMatchIndex + 1) % searchMatches.length;
                                    updateSearchDisplay();
                                    drawHighlights();
                                    navigateToMatch();
                                }
                            };

                            searchPrev.onclick = () => {
                                if (searchMatches.length > 0) {
                                    currentMatchIndex = (currentMatchIndex - 1 + searchMatches.length) % searchMatches.length;
                                    updateSearchDisplay();
                                    drawHighlights();
                                    navigateToMatch();
                                }
                            };

                            // Render page by page
                            canvases.forEach(item => {
                                pdf.getPage(item.pageNum).then(function(page) {
                                    const viewport = page.getViewport({ scale: 1.5 });
                                    item.viewport = viewport;

                                    const context = item.canvas.getContext('2d');
                                    item.canvas.height = viewport.height;
                                    item.canvas.width = viewport.width;

                                    item.hlCanvas.height = viewport.height;
                                    item.hlCanvas.width = viewport.width;

                                    const renderContext = {
                                        canvasContext: context,
                                        viewport: viewport
                                    };
                                    page.render(renderContext).promise.then(function() {
                                        renderedCount++;
                                        if (renderedCount === totalPages) {
                                            const srcLoader = document.getElementById('src-loader');
                                            if (srcLoader) srcLoader.style.display = 'none';
                                            if (container) container.style.display = 'flex';
                                            const srsBar = document.getElementById('srs-toolbar-bar');
                                            if (srsBar) srsBar.style.display = 'flex';
                                        }
                                    });
                                });
                            });
                        }).catch(function(err) {
                            console.error('[Amypo] PDFJS loading error:', err);
                            const srcLoader = document.getElementById('src-loader');
                            if (srcLoader) {
                                const loaderText = srcLoader.querySelector('div:nth-child(2)');
                                if (loaderText) {
                                    loaderText.innerText = 'Failed to load PDF pages: ' + err.message;
                                    loaderText.style.color = 'var(--amy-danger-text)';
                                }
                                const spinner = srcLoader.querySelector('.spinner');
                                if (spinner) {
                                    spinner.style.display = 'none';
                                }
                            }
                        });
                        return;
                    }

                    if (message.command === 'pdfDataError') {
                        const srcLoader = document.getElementById('src-loader');
                        if (srcLoader) {
                            const loaderText = srcLoader.querySelector('div:nth-child(2)');
                            if (loaderText) {
                                loaderText.innerText = 'Failed to load SRS document: ' + message.error;
                                loaderText.style.color = 'var(--amy-danger-text)';
                            }
                            const spinner = srcLoader.querySelector('.spinner');
                            if (spinner) {
                                spinner.style.display = 'none';
                            }
                        }
                        return;
                    }

                    if (message.state) {
                        wrapper.style.display = 'none';
                        qUi.style.display = 'flex';

                        const loader = document.getElementById('loader');
                        const dataView = document.getElementById('data-view');
                        const errorView = document.getElementById('error-view');

                        if (message.state === 'loading') {
                            loader.style.display = 'flex';
                            dataView.style.display = 'none';
                            errorView.style.display = 'none';
                        } else if (message.state === 'error') {
                            loader.style.display = 'none';
                            dataView.style.display = 'none';
                            errorView.style.display = 'block';
                            document.getElementById('error-msg').innerText = message.message || 'An error occurred';
                        } else if (message.state === 'loaded') {
                            loader.style.display = 'none';
                            errorView.style.display = 'none';
                            dataView.style.display = 'flex';

                            // Start assessment timer with server-synchronized elapsed seconds
                            const serverElapsedSec = typeof message.timer === 'number' ? message.timer : (timerElapsedSeconds || 0);
                            initAssessmentTimer(serverElapsedSec);

                            const payload = message.payload;
                            const qdata = Array.isArray(payload) ? payload[0] : payload;
                            currentQData = qdata;
                            advanceHowto(2);

                            if (qdata) {
                                // Show/Hide SRC tab based on testcases availability
                                const tabSrc = document.getElementById('tab-src');
                                if (tabSrc) {
                                    tabSrc.style.display = 'flex';
                                }

                                // Always reset to Question tab on load
                                switchTab('Q');
                                const pContainer = document.getElementById('pdf-container');
                                if (pContainer) {
                                    pContainer.innerHTML = '';
                                    pContainer.style.display = 'none';
                                }

                                document.getElementById('q-title').innerText = qdata?.question_name || qdata?.title || 'Question 1';
                                document.getElementById('q-desc').innerHTML = qdata?.description || qdata?.question || 'Empty Question Description';

                                // Display points/marks badge if available
                                if (qdata.mark) {
                                    totalQuestionMark = parseInt(qdata.mark);
                                    const marksBadge = document.getElementById('q-marks-badge');
                                    const marksVal = document.getElementById('q-marks-val');
                                    if (marksBadge && marksVal) {
                                        marksVal.innerText = String(totalQuestionMark);
                                        marksBadge.style.display = 'inline-flex';
                                    }
                                }

                                // Parse expected test case count from metadata
                                if (qdata.testcaseCount) {
                                    try {
                                        const counts = JSON.parse(qdata.testcaseCount);
                                        // Take spring count as priority, fallback to react
                                        expectedTestCount = parseInt(counts.spring || counts.react || 0);
                                        const tcChip = document.getElementById('q-testcount');
                                        const tcVal = document.getElementById('q-testcount-val');
                                        if (tcChip && tcVal && expectedTestCount > 0) {
                                            tcVal.innerText = String(expectedTestCount);
                                            tcChip.style.display = 'inline-flex';
                                        }
                                        console.log('[Amypo] Expected test case count:', expectedTestCount);
                                    } catch(e) {
                                        console.warn('[Amypo] Failed to parse testcaseCount:', qdata.testcaseCount);
                                    }
                                }
                            }
                        } else if (message.state === 'status') {
                            // Verify results open the results dialog instead of a toast
                            if (!message.payload) {
                                showNotification(message.text, message.type, message.type === 'error' ? 5000 : 3500);
                            }

                            // Update cloud sync badge
                            if (message.type === 'success') {
                                setSyncStatus('synced', 'Synced');
                                if (message.text && (message.text.includes('Saved') || message.text.includes('cloud'))) {
                                    console.log('[Amypo] Save Successful');
                                } else if (message.text && (message.text.includes('Pulled') || message.text.includes('pull') || message.text.includes('Pull'))) {
                                    console.log('[Amypo] Pull Successfully');
                                    const pullLbl = document.getElementById('pull-status-label');
                                    if (pullLbl) pullLbl.innerText = 'Up to date';
                                } else if (message.text && (message.text.includes('submitted') || message.text.includes('Final'))) {
                                    console.log('[Amypo] Final Submit Successful');
                                    advanceHowto(5);
                                }
                            } else if (message.type === 'error') {
                                setSyncStatus('error', 'Sync error');
                                const pullLbl = document.getElementById('pull-status-label');
                                if (pullLbl && pullLbl.innerText === 'Pulling...') pullLbl.innerText = 'Sync code';
                            }

                            // Re-enable save button on success or error
                            if (message.type === 'success' || message.type === 'error') {
                                const sBtn = document.getElementById('save-btn');
                                if (sBtn) {
                                    sBtn.disabled = false;
                                    document.getElementById('save-spinner').style.display = 'none';
                                }
                                const pBtn = document.getElementById('pull-btn');
                                if (pBtn) {
                                    pBtn.disabled = false;
                                    const ps = document.getElementById('pull-spinner');
                                    if (ps) ps.style.display = 'none';
                                }

                                // Clean up verify overlay and logic only for verification messages
                                if (message.payload || (message.text && (message.text.includes('test') || message.text.includes('Verification')))) {
                                    const vBtn = document.getElementById('verify-btn');
                                    if (vBtn) {
                                        vBtn.disabled = false;
                                    }
                                    const vOverlay = document.getElementById('verify-overlay');
                                    if (vOverlay) {
                                        vOverlay.style.display = 'none';
                                    }
                                    if (vInterval) clearTimeout(vInterval);
                                }

                                // Re-enable submit button on results
                                const subBtn = document.getElementById('submit-btn');
                                if (subBtn) {
                                    subBtn.disabled = false;
                                    const subSpinner = document.getElementById('submit-spinner');
                                    if (subSpinner) subSpinner.style.display = 'none';
                                }

                                // Show results modal if payload exists
                                if (message.payload) {
                                    const payload = message.payload;
                                    const results = payload.test_results || {};

                                    const totalDisplay = expectedTestCount > 0 ? expectedTestCount : (results.total || 0);
                                    const passed = results.passed || 0;
                                    const failed = Math.max(0, totalDisplay - passed);

                                    document.getElementById('res-total').innerText = totalDisplay;
                                    document.getElementById('res-passed').innerText = passed;
                                    document.getElementById('res-failed').innerText = failed;

                                    const multiplier = totalQuestionMark > 0 ? totalQuestionMark : 10;
                                    const score = totalDisplay > 0 ? ((passed / totalDisplay) * multiplier).toFixed(2) : "0.00";
                                    document.getElementById('res-score').innerText = score;
                                    const scoreMax = document.getElementById('res-score-max');
                                    if (scoreMax) scoreMax.innerText = '/ ' + multiplier;

                                    const pct = totalDisplay > 0 ? Math.round((passed / totalDisplay) * 100) : 0;
                                    const resultState = pct === 100 ? 'state-pass' : (pct > 0 ? 'state-partial' : 'state-fail');
                                    const pBar = document.getElementById('res-progress-fill');
                                    if (pBar) {
                                        pBar.style.width = pct + '%';
                                        pBar.className = 'res-progress-fill ' + resultState;
                                    }
                                    const pTag = document.getElementById('res-progress-pct');
                                    if (pTag) {
                                        pTag.innerText = pct + '% passed';
                                        pTag.className = 'res-progress-tag ' + resultState;
                                    }
                                    lastResult = { passed: passed, total: totalDisplay, pct: pct };
                                    const checkWrap = document.getElementById('status-check');
                                    const checkFill = document.getElementById('status-check-fill');
                                    const checkVal = document.getElementById('status-check-val');
                                    if (checkWrap) checkWrap.style.display = 'inline-flex';
                                    if (checkFill) {
                                        checkFill.style.width = pct + '%';
                                        checkFill.className = 'mini-fill ' + resultState;
                                    }
                                    if (checkVal) checkVal.innerText = passed + ' / ' + totalDisplay;
                                    const tabBadge = document.getElementById('res-tab-badge');
                                    if (tabBadge) {
                                        tabBadge.innerText = pct + '%';
                                        tabBadge.className = 'tab-badge tab-badge-result ' + resultState;
                                        tabBadge.style.display = 'inline-block';
                                    }
                                    advanceHowto(pct === 100 ? 4 : 3);

                                    const iconBadge = document.getElementById('res-icon-badge');
                                    if (iconBadge) iconBadge.className = 'result-modal-icon-badge ' + resultState;
                                    const resTitle = document.getElementById('res-title');
                                    const resSubtitle = document.getElementById('res-subtitle');
                                    if (resTitle) {
                                        resTitle.innerText = pct === 100 ? 'All tests passed!' : (passed + ' of ' + totalDisplay + ' tests passed');
                                    }
                                    if (resSubtitle) {
                                        resSubtitle.innerText = pct === 100
                                            ? 'Great work. You can submit when you are ready.'
                                            : (pct > 0
                                                ? 'Fix the failed tests below, then run Check Verify again.'
                                                : 'None of the tests passed yet. Check the details below.');
                                    }

                                    const passedList = results.passedTests || [];
                                    const failedList = results.failedTests || [];

                                    // Surface the Results button in the content header

                                    function renderTestList(el, list, isPassed) {
                                        if (!el) return;
                                        if (list && list.length > 0) {
                                            var rowClass = isPassed ? 'test-item-row passed' : 'test-item-row failed';
                                            var badgeClass = isPassed ? 'test-item-badge passed' : 'test-item-badge failed';
                                            var badgeIcon = isPassed ? '✓' : '✕';
                                            el.innerHTML = list.map(function(item) {
                                                return '<div class="' + rowClass + '">' +
                                                    '<span class="' + badgeClass + '">' + badgeIcon + '</span>' +
                                                    '<span>' + item + '</span>' +
                                                '</div>';
                                            }).join('');
                                        } else {
                                            el.innerHTML = '<div class="test-empty">' + (isPassed ? 'No tests passed yet' : 'No failed tests') + '</div>';
                                        }
                                    }

                                    if (payload.spring_results && payload.react_results) {
                                        // Fullstack View
                                        const tSec = document.getElementById('res-test-cases-section');
                                        if(tSec) tSec.style.display = 'none';

                                        const stdTerm = document.getElementById('standard-terminal-section');
                                        if(stdTerm) stdTerm.style.display = 'none';

                                        const fsSec = document.getElementById('res-fs-cases-section');
                                        if(fsSec) fsSec.style.display = 'block';

                                        // Spring Data
                                        const pBoxSpring = document.getElementById('res-fs-spring-passed');
                                        renderTestList(pBoxSpring, payload.spring_results.passedTests || [], true);

                                        const fBoxSpring = document.getElementById('res-fs-spring-failed');
                                        renderTestList(fBoxSpring, payload.spring_results.failedTests || [], false);

                                        // React Data
                                        const pBoxReact = document.getElementById('res-fs-react-passed');
                                        renderTestList(pBoxReact, payload.react_results.passedTests || [], true);

                                        const fBoxReact = document.getElementById('res-fs-react-failed');
                                        renderTestList(fBoxReact, payload.react_results.failedTests || [], false);

                                        const tBoxSpring = document.getElementById('res-fs-spring-terminal');
                                        if (tBoxSpring) tBoxSpring.innerText = payload.spring_terminal_output || 'No output.';

                                        const tBoxReact = document.getElementById('res-fs-react-terminal');
                                        if (tBoxReact) tBoxReact.innerText = payload.react_terminal_output || 'No output.';

                                    } else {
                                        // Standard View
                                        const fsSec = document.getElementById('res-fs-cases-section');
                                        if(fsSec) fsSec.style.display = 'none';

                                        const stdTerm = document.getElementById('standard-terminal-section');
                                        if(stdTerm) stdTerm.style.display = 'block';

                                        if (passedList.length > 0 || failedList.length > 0) {
                                            const tSec = document.getElementById('res-test-cases-section');
                                            if(tSec) tSec.style.display = 'block';

                                            const pBox = document.getElementById('res-passed-tests');
                                            renderTestList(pBox, passedList, true);

                                            const fBox = document.getElementById('res-failed-tests');
                                            renderTestList(fBox, failedList, false);
                                        } else {
                                            const tSec = document.getElementById('res-test-cases-section');
                                            if(tSec) tSec.style.display = 'none';
                                        }

                                        const terminalBox = document.getElementById('res-terminal');
                                        if (payload.full_terminal_output) {
                                            terminalBox.innerText = payload.full_terminal_output;
                                            terminalBox.className = 'terminal-box';
                                        } else {
                                            terminalBox.innerText = 'No details available.';
                                            terminalBox.className = 'terminal-box terminal-empty';
                                        }
                                    }

                                    if (resOverlay) resOverlay.style.display = 'flex';
                                }
                            }
                        } else if (message.state === 'saved') {
                             lastSavedTimestamp = message.timestamp;
                             updateRelativeTime();
                             advanceHowto(3);
                             setSyncStatus('synced', 'Synced');

                             // Also re-enable here just in case
                             const sBtn = document.getElementById('save-btn');
                             if (sBtn) {
                                 sBtn.disabled = false;
                                 document.getElementById('save-spinner').style.display = 'none';
                             }
                        }
                    }
                });

                vscode.postMessage({ command: 'ready' });
            </script>
        </body>
        </html>`;
	}
}

function getNonce() {
	let text = "";
	const possible =
		"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
	for (let i = 0; i < 32; i++) {
		text += possible.charAt(Math.floor(Math.random() * possible.length));
	}
	return text;
}
