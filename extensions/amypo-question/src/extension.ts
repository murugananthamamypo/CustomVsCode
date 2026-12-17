/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { exec, execFile } from 'child_process';
import { promisify } from 'util';
import axios from 'axios';

import { EduViewProvider } from './webview/EduModal';
import { submitData, jsonsubmitData, fetchData } from './services/axios/submissions';
import { verifySpringBoot, verifyReact, verifyReactSpring, verifySelenium } from './services/verificationService';
import { WindowsMonitor, createMonitorScript } from './services/windowsMonitor';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

function normalizeServerType(type: string | undefined | null): 'development' | 'production' | null {
	const lower = (type ?? '').toLowerCase().trim();
	if (lower === 'dev' || lower === 'dv' || lower === 'development' || lower.startsWith('dev')) {
		return 'development';
	}
	if (lower === 'prod' || lower === 'produ' || lower === 'production' || lower.startsWith('prod')) {
		return 'production';
	}
	return null;
}

function getApiUrl(type: string | undefined | null): string {
	const normalized = normalizeServerType(type);
	if (normalized === 'development') {
		return 'https://1102amy21.amypo.ai/api';
	}
	return 'https://endpoint.amypo.ai/api';
}

function getStorageUrl(type: string | undefined | null): string {
	const normalized = normalizeServerType(type);
	if (normalized === 'development') {
		return 'https://1102amy21.amypo.ai/storage';
	}
	return 'https://endpoint.amypo.ai/storage';
}

function getVersionUrl(type: string | undefined | null): string {
	const normalized = normalizeServerType(type);
	if (normalized === 'development') {
		return 'https://1102amy21.amypo.ai/storage/products/version.json';
	}
	return 'https://endpoint.amypo.ai/storage/products/version.json';
}

let server_type: string = 'production';
let API_URL: string = 'https://endpoint.amypo.ai/api';

let GITHUB_TOKEN = '';
let GIT_URL = '';

/** Masks the GitHub token in text. Failed git commands put the full authenticated URL in their error. */
function redactToken(text: unknown): string {
	const str = String(text ?? '');
	return GITHUB_TOKEN ? str.split(GITHUB_TOKEN).join('***') : str;
}

// Auto-Update

/** Adds a timestamp query parameter so CDNs / proxies / HTTP caches can't return an old copy. */
function withCacheBuster(url: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
}

const NO_CACHE_HEADERS = { 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Pragma': 'no-cache' };
const UPDATE_ATTEMPT_KEY = 'amypo.question.lastUpdateAttempt';
const UPDATE_RETRY_WINDOW_MS = 10 * 60 * 1000;

/** Removes previously downloaded VSIX files of this extension from the temp update folder. */
async function removeStaleVsixFiles(tempDir: string, prefix: string): Promise<void> {
	try {
		for (const entry of await fs.promises.readdir(tempDir)) {
			if (entry.startsWith(prefix) && entry.endsWith('.vsix')) {
				await fs.promises.unlink(path.join(tempDir, entry)).catch(() => { });
			}
		}
	} catch { }
}

async function checkForExtensionUpdate(context: vscode.ExtensionContext): Promise<boolean> {
	// Skip auto-update if running in development mode to prevent overwriting local code
	if (vscode.env.appRoot.toLowerCase().includes('customvscode') || vscode.env.machineId === 'some-dev-id') {
		console.log('[Amypo Update] Development mode detected: Skipping auto-update check.');
		return false;
	}

	const statusBarItem = vscode.window.setStatusBarMessage('$(sync~spin) Amypo: Checking for updates...');
	try {
		const currentVersion = context.extension.packageJSON?.version ?? '0.0.0';
		console.log(`[Amypo Update] Current version: ${currentVersion}`);

		// ── Fetch version.json from private server
		const versionUrl = getVersionUrl(server_type);
		const versionResp = await axios.get(
			withCacheBuster(versionUrl),
			{
				timeout: 5000,
				headers: NO_CACHE_HEADERS,
				validateStatus: (status) => status === 200
			}
		);
		statusBarItem.dispose();

		// ✅ Server returns an object with "extensions" array
		const extensionData = versionResp.data.extensions?.find((e: any) => e.id === 'AMYPO.amypo-question-latest');
		const latestVersion = extensionData?.version;
		const downloadUrl = extensionData?.downloadUrl;

		if (!latestVersion || !downloadUrl) {
			console.log('[Amypo Update] Extension "AMYPO.amypo-question-latest" not found in version.json — skipping.');
			return false;
		}

		console.log(`[Amypo Update] Server: ${latestVersion} | Current: ${currentVersion}`);

		if (currentVersion === latestVersion) {
			console.log('[Amypo Update] Already up to date.');
			return false;
		}

		if (!compareVersions(latestVersion, currentVersion)) {
			console.log('[Amypo Update] No newer version.');
			return false;
		}

		console.log(`[Amypo Update] New version found: ${latestVersion}`);

		// ── Guard against an install/reload loop when the served VSIX is still the old one
		const lastAttempt = context.globalState.get<{ version: string; time: number }>(UPDATE_ATTEMPT_KEY);
		if (lastAttempt && lastAttempt.version === latestVersion &&Date.now() - lastAttempt.time < UPDATE_RETRY_WINDOW_MS) {
			console.warn(`[Amypo Update] Already tried installing v${latestVersion} but v${currentVersion} is still running — skipping to avoid a reload loop.`);
			return false;
		}
		await context.globalState.update(UPDATE_ATTEMPT_KEY, { version: latestVersion, time: Date.now() });

		// ── Download VSIX from private server
		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: `Amypo: Updating to v${latestVersion}...`,
			cancellable: false
		}, async (progress) => {

			progress.report({ message: 'Downloading...' });

			const vsixResp = await axios.get(withCacheBuster(downloadUrl), {
				responseType: 'arraybuffer',
				timeout: 60000,
				headers: NO_CACHE_HEADERS,
				validateStatus: (status) => status === 200
			});

			progress.report({ message: 'Saving...' });

			const tempDir = path.join(os.tmpdir(), 'amypo-updates');
			await fs.promises.mkdir(tempDir, { recursive: true });
			await removeStaleVsixFiles(tempDir, 'amypo-question-');

			const vsixPath = path.join(
				tempDir,
				`amypo-question-${latestVersion}.vsix`
			);

			await fs.promises.writeFile(vsixPath, Buffer.from(vsixResp.data));
			console.log(`[Amypo Update] VSIX saved: ${vsixPath}`);

			progress.report({ message: 'Installing...' });

			await vscode.commands.executeCommand(
				'workbench.extensions.installExtension',
				vscode.Uri.file(vsixPath)
			);

			try { await fs.promises.unlink(vsixPath); } catch { }

			progress.report({ message: 'Done!' });
		});

		// ── Auto Reload
		vscode.window.showInformationMessage(`✅ Amypo updated to v${latestVersion}. Reloading...`);
		vscode.commands.executeCommand('workbench.action.reloadWindow');

		return true;

	} catch (error: any) {
		console.warn('[Amypo Update] Update check skipped:', error.message);
		return false;
	}
}

// ── Version compare helper
function compareVersions(versionA: string, versionB: string): boolean {
	const a = versionA.split('.').map(Number);
	const b = versionB.split('.').map(Number);
	for (let i = 0; i < 3; i++) {
		if ((a[i] || 0) > (b[i] || 0)) { return true; }
		if ((a[i] || 0) < (b[i] || 0)) { return false; }
	}
	return false;
}

// ✅ Add this ABOVE activate() function
const killProcess = async (pid: number): Promise<void> => {
	try {
		if (process.platform === 'win32') {
			await execAsync(`taskkill /F /PID ${pid}`);
		} else {
			// Support both Linux and macOS (darwin)
			await execAsync(`kill -9 ${pid}`);
		}
		console.log(`[Amypo Security] Killed unauthorized process PID: ${pid}`);
	} catch (err) {
		console.warn(`[Amypo Security] Could not kill PID ${pid}:`, err);
	}
};

// ── Fallback live PATH discovery from Registry on Windows (to prevent stale environment variables via protocol handlers)
async function refreshWindowsPathFromRegistry(): Promise<string | null> {
	if (process.platform !== 'win32') {
		return null;
	}
	try {
		// Resolve the absolute path to reg.exe to bypass the stripped PATH lookup issue
		const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
		const regExe = path.join(systemRoot, 'System32', 'reg.exe');

		// Standard system paths as a base safety net (always injected)
		const standardPaths = [
			path.join(systemRoot, 'System32'),
			systemRoot,
			path.join(systemRoot, 'System32', 'Wbem'),
			path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
			path.join(systemRoot, 'System32', 'OpenSSH')
		];

		let machinePath = '';
		let userPath = '';

		// *** KEY FIX: Use execFileAsync, NOT execAsync ***
		// execAsync (child_process.exec) needs to find cmd.exe via PATH to spawn a shell.
		// When PATH is stripped (protocol handler launch), cmd.exe can't be found → silent failure.
		// execFileAsync (child_process.execFile) runs the binary DIRECTLY — no shell needed.
		if (fs.existsSync(regExe)) {
			const [machineRes, userRes] = await Promise.all([
				execFileAsync(regExe, ['query', 'HKLM\\System\\CurrentControlSet\\Control\\Session Manager\\Environment', '/v', 'Path']).catch(() => ({ stdout: '' })),
				execFileAsync(regExe, ['query', 'HKCU\\Environment', '/v', 'Path']).catch(() => ({ stdout: '' }))
			]);

			const parseRegPath = (output: string | Buffer) => {
				const text = typeof output === 'string' ? output : output.toString();
				if (!text) return '';
				const lines = text.split('\n');
				for (const line of lines) {
					if (line.includes('REG_EXPAND_SZ') || line.includes('REG_SZ')) {
						const parts = line.split(/REG_EXPAND_SZ|REG_SZ/);
						if (parts.length > 1) {
							return parts[1].trim();
						}
					}
				}
				return '';
			};

			const expandEnvVars = (str: string) => {
				return str.replace(/%([^%]+)%/g, (_, name) => {
					const key = Object.keys(process.env).find(k => k.toLowerCase() === name.toLowerCase());
					return key ? process.env[key] || '' : `%${name}%`;
				});
			};

			machinePath = expandEnvVars(parseRegPath(machineRes.stdout));
			userPath = expandEnvVars(parseRegPath(userRes.stdout));
			console.log('[Amypo] Registry query succeeded via execFile (no shell).');
		} else {
			console.warn('[Amypo] reg.exe not found at standard path:', regExe);
		}

		// Dynamically discover tool install paths — works for ANY version/location
		const commonToolDirs: string[] = [];

		// --- Git: standard install locations ---
		commonToolDirs.push(
			'C:\\Program Files\\Git\\cmd',
			'C:\\Program Files\\Git\\bin',
			'C:\\Program Files (x86)\\Git\\cmd'
		);

		// --- Node.js: standard + user-level installs ---
		commonToolDirs.push(
			'C:\\Program Files\\nodejs',
			'C:\\Program Files (x86)\\nodejs'
		);

		// --- Java: scan ALL JDK versions dynamically ---
		const javaDirs = ['C:\\Program Files\\Java', 'C:\\Program Files (x86)\\Java'];
		for (const javaBase of javaDirs) {
			try {
				if (fs.existsSync(javaBase)) {
					const entries = fs.readdirSync(javaBase);
					for (const entry of entries) {
						const binDir = path.join(javaBase, entry, 'bin');
						if (fs.existsSync(binDir)) {
							commonToolDirs.push(binDir);
						}
					}
				}
			} catch { /* skip if can't read */ }
		}

		// --- Maven: scan ALL Maven versions dynamically ---
		const mavenSearchDirs = [
			'C:\\Program Files',
			'C:\\Program Files (x86)',
			'C:\\tools',
			'C:\\dev',
			'C:\\',
		];
		for (const searchDir of mavenSearchDirs) {
			try {
				if (fs.existsSync(searchDir)) {
					const entries = fs.readdirSync(searchDir);
					for (const entry of entries) {
						if (entry.toLowerCase().includes('maven')) {
							const binDir = path.join(searchDir, entry, 'bin');
							if (fs.existsSync(binDir)) {
								commonToolDirs.push(binDir);
							}
						}
					}
				}
			} catch { /* skip */ }
		}

		// --- User-level installs (LocalAppData, AppData, nvm, etc.) ---
		if (process.env.LOCALAPPDATA) {
			commonToolDirs.push(
				path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd'),
				path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs')
			);
		}
		if (process.env.APPDATA) {
			commonToolDirs.push(
				path.join(process.env.APPDATA, 'npm'),
				path.join(process.env.APPDATA, 'nvm')  // nvm-windows
			);
		}
		// Chocolatey installs
		const chocoPath = process.env.ChocolateyInstall || 'C:\\ProgramData\\chocolatey';
		commonToolDirs.push(path.join(chocoPath, 'bin'));

		// JAVA_HOME / MAVEN_HOME / M2_HOME environment variables (if set)
		if (process.env.JAVA_HOME) { commonToolDirs.push(path.join(process.env.JAVA_HOME, 'bin')); }
		if (process.env.MAVEN_HOME) { commonToolDirs.push(path.join(process.env.MAVEN_HOME, 'bin')); }
		if (process.env.M2_HOME) { commonToolDirs.push(path.join(process.env.M2_HOME, 'bin')); }

		const existingToolDirs = commonToolDirs.filter(dir => {
			try { return fs.existsSync(dir); } catch { return false; }
		});

		// Merge everything: standard system paths + registry paths + hardcoded tool paths
		const allPaths = [...standardPaths, ...machinePath.split(';'), ...userPath.split(';'), ...existingToolDirs]
			.filter(dir => dir.trim() !== '');

		if (allPaths.length > 0) {
			const pathEnvKey = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'PATH';
			const currentPath = process.env[pathEnvKey] || '';
			const currentPathDirs = currentPath.split(';');

			// Deduplicate: registry + tool paths first, then existing
			const uniqueDirs = Array.from(new Set([...allPaths, ...currentPathDirs]))
				.filter(dir => dir.trim() !== '');

			const finalPath = uniqueDirs.join(';');
			process.env[pathEnvKey] = finalPath;
			console.log('[Amypo] Process PATH refreshed. Total dirs:', uniqueDirs.length);
			return finalPath;
		}
	} catch (err) {
		console.warn('[Amypo] Failed to refresh PATH from Registry:', err);
	}
	return null;
}

// ── Fallback Git PATH discovery for Windows
async function ensureGitInPath(): Promise<void> {
	try {
		// Use execFileAsync to verify git — no shell needed
		await execFileAsync('git', ['--version']);
		console.log('[Amypo] Git is already accessible in PATH.');
		return;
	} catch {
		console.log('[Amypo] Git not found on PATH. Attempting to locate Git in standard locations...');
	}

	if (process.platform !== 'win32') {
		return;
	}

	const possibleGitPaths = [
		process.env['ProgramW6432'] ? path.join(process.env['ProgramW6432'], 'Git', 'cmd', 'git.exe') : null,
		process.env['ProgramW6432'] ? path.join(process.env['ProgramW6432'], 'Git', 'bin', 'git.exe') : null,
		process.env['ProgramFiles'] ? path.join(process.env['ProgramFiles'], 'Git', 'cmd', 'git.exe') : null,
		process.env['ProgramFiles'] ? path.join(process.env['ProgramFiles'], 'Git', 'bin', 'git.exe') : null,
		process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Git', 'cmd', 'git.exe') : null,
		process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Git', 'bin', 'git.exe') : null,
		process.env['LocalAppData'] ? path.join(process.env['LocalAppData'], 'Programs', 'Git', 'cmd', 'git.exe') : null,
		process.env['LocalAppData'] ? path.join(process.env['LocalAppData'], 'Programs', 'Git', 'bin', 'git.exe') : null,
		'C:\\Program Files\\Git\\cmd\\git.exe',
		'C:\\Program Files\\Git\\bin\\git.exe',
		'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
		'C:\\Program Files (x86)\\Git\\bin\\git.exe'
	].filter((p): p is string => !!p);

	for (const gitPath of possibleGitPaths) {
		try {
			if (fs.existsSync(gitPath)) {
				const gitDir = path.dirname(gitPath);
				// Use execFileAsync — runs git.exe directly, no shell
				await execFileAsync(gitPath, ['--version']);
				console.log(`[Amypo] Found Git at: ${gitPath}. Adding to PATH.`);

				const pathEnvKey = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'PATH';
				const separator = ';';
				const currentPath = process.env[pathEnvKey] || '';
				process.env[pathEnvKey] = `${gitDir}${separator}${currentPath}`;

				console.log('[Amypo] Git successfully added to PATH.');
				return;
			}
		} catch (err) {
			console.warn(`[Amypo] Found Git at ${gitPath} but validation failed:`, err);
		}
	}
	console.error('[Amypo] Git could not be located in standard paths.');
}

// ── Diagnostic log file ──
// Copies "[Amypo…" console lines to %LOCALAPPDATA%\amypo\logs\amypo-question.log so problems on
// lab machines can be diagnosed without DevTools. Tokens and secrets are redacted.
const LOG_MAX_BYTES = 2 * 1024 * 1024;
let logWriteChain: Promise<void> = Promise.resolve();

function redactSecrets(text: string): string {
	return text
		.replace(/(token["']?\s*[:=]\s*["']?)[^\s&"',}]+/gi, '$1***')
		.replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer ***')
		.replace(/\b\d+\|[A-Za-z0-9]{20,}\b/g, '***')
		.replace(/\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]+/g, '***')
		.replace(/\b[a-f0-9]{40,}\b/gi, '***')
		.replace(/\/\/[^/\s@]+@github\.com/gi, '//***@github.com');
}

function installFileLogger(): void {
	const logDir = path.join(process.env.LOCALAPPDATA || os.homedir(), 'amypo', 'logs');
	const logFile = path.join(logDir, 'amypo-question.log');

	const write = (level: string, args: unknown[]) => {
		const first = typeof args[0] === 'string' ? args[0] : '';
		if (!first.includes('[Amypo')) {
			return;
		}
		const text = args.map(a => {
			if (typeof a === 'string') { return a; }
			if (a instanceof Error) { return `${a.message}\n${a.stack ?? ''}`; }
			try { return JSON.stringify(a)?.substring(0, 2000) ?? String(a); } catch { return String(a); }
		}).join(' ');
		const line = `${new Date().toISOString()} [${level}] ${redactSecrets(text)}\n`;
		logWriteChain = logWriteChain.then(async () => {
			try {
				await fs.promises.mkdir(logDir, { recursive: true });
				const stat = await fs.promises.stat(logFile).catch(() => undefined);
				if (stat && stat.size > LOG_MAX_BYTES) {
					await fs.promises.rename(logFile, logFile + '.old').catch(() => undefined);
				}
				await fs.promises.appendFile(logFile, line, 'utf8');
			} catch { /* logging must never break the extension */ }
		});
	};

	for (const level of ['log', 'warn', 'error'] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			original(...args);
			write(level, args);
		};
	}
}

//  Activate
export async function activate(context: vscode.ExtensionContext) {
	installFileLogger();
	console.log('[Amypo Question] Activating…', {
		version: context.extension.packageJSON?.version,
		workspaceFolder: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '(none)',
		testStarted: context.globalState.get<boolean>('amypo.testStarted') === true,
		hasCachedQuestion: !!context.globalState.get('amypo.cachedQuestion'),
		hasCourseInfo: !!context.globalState.get('amypo.courseInfo'),
	});

	// Immediately restore server_type from globalState if previously saved
	const savedServerType = context.globalState.get<string>('amypo.serverType');
	const restoredServerType = normalizeServerType(savedServerType);
	if (restoredServerType) {
		server_type = restoredServerType;
		API_URL = getApiUrl(server_type);
		console.log(`[Amypo] Initial server_type restored from globalState: ${server_type} (${API_URL})`);
	}

	// Refresh Windows PATH from Registry to resolve stale environment from protocol handler launch
	try {
		const registryPath = await refreshWindowsPathFromRegistry();
		if (registryPath) {
			context.environmentVariableCollection.prepend('PATH', registryPath + ';');
			context.environmentVariableCollection.prepend('Path', registryPath + ';');
			context.environmentVariableCollection.prepend('path', registryPath + ';');
		}
	} catch (pathErr) {
		console.error('[Amypo] Error refreshing Windows PATH:', pathErr);
	}

	// Try to find Git and fix PATH if missing
	try {
		await ensureGitInPath();
	} catch (gitErr) {
		console.error('[Amypo] Error during Git PATH detection:', gitErr);
	}

	// 🔒 Security & AI Restriction: Disable intrusive notifications, Copilot prompts, and dependency checkups during tests
	/**
	 * Settings writes can stall while the workspace is switching or while other extensions
	 * (e.g. the Java extensions on a Spring Boot project) write the same workspace file.
	 * Never let that block activation or the question panel.
	 */
	const SETTINGS_TIMEOUT_MS = 8000;
	const enforceAssessmentSecuritySettings = async (targetProjectPath?: string | null): Promise<void> => {
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<void>(resolve => {
			timer = setTimeout(() => {
				console.warn('[Amypo Security] Applying assessment settings timed out — continuing.');
				resolve();
			}, SETTINGS_TIMEOUT_MS);
		});
		try {
			await Promise.race([applyAssessmentSecuritySettings(targetProjectPath), timeout]);
		} finally {
			clearTimeout(timer);
		}
	};

	const applyAssessmentSecuritySettings = async (targetProjectPath?: string | null): Promise<void> => {
		// Project-level settings file first: it is plain file IO and cannot stall
		writeProjectSecuritySettings(targetProjectPath);

		// Each write on its own, so one failure (e.g. an unregistered java.* setting when the
		// Java extensions are not installed) does not skip the remaining settings
		const updates: [string, string, unknown, vscode.ConfigurationTarget][] = [
			['java.dependency', 'enableDependencyCheckup', false, vscode.ConfigurationTarget.Global],
			['java.dependency', 'enableDependencyCheckup', false, vscode.ConfigurationTarget.Workspace],
			['extensions', 'ignoreRecommendations', true, vscode.ConfigurationTarget.Global],
			['extensions', 'ignoreRecommendations', true, vscode.ConfigurationTarget.Workspace],
			['workbench.tips', 'enabled', false, vscode.ConfigurationTarget.Global],
			// Explicitly block AI extension tools & Copilot modernization prompts
			['chat', 'extensionTools.enabled', false, vscode.ConfigurationTarget.Global],
			['github.copilot', 'enable', { '*': false }, vscode.ConfigurationTarget.Global],
		];
		for (const [section, key, value, target] of updates) {
			try {
				await vscode.workspace.getConfiguration(section).update(key, value, target);
			} catch (confErr) {
				console.warn(`[Amypo Security] Could not set ${section}.${key}:`, (confErr as Error)?.message);
			}
		}
	};

	const writeProjectSecuritySettings = (targetProjectPath?: string | null): void => {
		try {
			if (targetProjectPath && fs.existsSync(targetProjectPath)) {
				const vscodeDir = path.join(targetProjectPath, '.vscode');
				if (!fs.existsSync(vscodeDir)) {
					fs.mkdirSync(vscodeDir, { recursive: true });
				}
				const settingsFile = path.join(vscodeDir, 'settings.json');
				let currentSettings: any = {};
				if (fs.existsSync(settingsFile)) {
					try {
						currentSettings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
					} catch { }
				}
				currentSettings['java.dependency.enableDependencyCheckup'] = false;
				currentSettings['extensions.ignoreRecommendations'] = true;
				currentSettings['workbench.tips.enabled'] = false;
				currentSettings['chat.extensionTools.enabled'] = false;
				currentSettings['github.copilot.enable'] = { '*': false };
				fs.writeFileSync(settingsFile, JSON.stringify(currentSettings, null, 4), 'utf8');
				console.log('[Amypo Security] Assessment security settings written to:', settingsFile);
			}
		} catch (fileErr) {
			console.warn('[Amypo Security] Failed to write project security settings:', fileErr);
		}
	};

	// ── Deep link intake — registered before anything slow ──
	// The portal link is saved immediately. If this window reloads before the link is
	// processed (e.g. the self-update below installs a new version on first launch), the
	// next activation replays it instead of showing "Data Not Received".
	const PENDING_LINK_KEY = 'amypo.pendingDeepLink';
	const PENDING_LINK_MAX_AGE_MS = 5 * 60 * 1000;
	let deepLinkProcessor: ((uri: vscode.Uri) => Promise<void>) | undefined;
	const queuedLinks: vscode.Uri[] = [];

	context.subscriptions.push(
		vscode.window.registerUriHandler({
			async handleUri(uri: vscode.Uri) {
				await context.globalState.update(PENDING_LINK_KEY, { uri: uri.toString(), time: Date.now() });
				if (deepLinkProcessor) {
					await deepLinkProcessor(uri);
				} else {
					console.log('[Amypo] Deep link received during activation — queued.');
					queuedLinks.push(uri);
				}
			}
		})
	);

	await enforceAssessmentSecuritySettings();

	//  Auto-Update Check (blocking)
	try {
		const isUpdated = await checkForExtensionUpdate(context);
		if (isUpdated) {
			console.log('[Amypo] Extension successfully updated, halting initialization.');
			return;
		}
	} catch (err) {
		console.warn('[Amypo Update] Blocking update check error:', err);
	}

	// No Recovery Logic needed for virtual drives anymore

	let freshLaunchTimer: NodeJS.Timeout | undefined;

	const processDeepLink = async (uri: vscode.Uri): Promise<void> => {
				// Being processed now, so it must not be replayed by a later activation
				await context.globalState.update(PENDING_LINK_KEY, undefined);

				if (freshLaunchTimer) {
					clearTimeout(freshLaunchTimer);
					freshLaunchTimer = undefined;
				}

				console.log('========================================');
				console.log('[Amypo] Deep link received!');
				console.log('[Amypo] Full URI:', uri.toString());
				console.log('[Amypo] Scheme:', uri.scheme);
				console.log('[Amypo] Path:', uri.path);
				console.log('[Amypo] Raw Query:', uri.query);
				console.log('========================================');

				const params = new URLSearchParams(uri.query);

				const allocation_id = parseInt(params.get('allocation_id') ?? '0');
				const test_type = parseInt(params.get('test_type') ?? '0');
				let module_id = parseInt(params.get('module_id') ?? '0');
				const token = params.get('token') ?? '';
				const rawServerType = params.get('server_type');
				const normalizedServer = normalizeServerType(rawServerType);

				console.log('[Amypo] Parsed Params:');
				console.log('  allocation_id :', allocation_id);
				console.log('  test_type     :', test_type);
				console.log('  module_id     :', module_id);
				console.log('  token         :', token);
				console.log('  server_type   :', rawServerType, '->', normalizedServer);
				console.log('========================================');

				// The same deep link can be delivered again to the extension host that starts after
				// the project folder is opened. Handling it twice would re-run the test start
				// (and re-clone the open project) while the session restore is showing the question.
				const DUPLICATE_LINK_WINDOW_MS = 5 * 60 * 1000;
				const uriKey = uri.toString();
				const lastLink = context.globalState.get<{ uri: string; time: number }>('amypo.lastDeepLink');
				const openFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
				const amypoRoot = path.join(process.env.LOCALAPPDATA || os.homedir(), 'amypo', 'workspace');
				const projectIsOpen = openFolder.replace(/\\/g, '/').toLowerCase().startsWith(amypoRoot.replace(/\\/g, '/').toLowerCase());
				if (lastLink && lastLink.uri === uriKey && Date.now() - lastLink.time < DUPLICATE_LINK_WINDOW_MS
					&& projectIsOpen && context.globalState.get<boolean>('amypo.testStarted') === true) {
					console.log('[Amypo] Duplicate deep link after workspace switch — ignored, session restore handles it.');
					return;
				}
				await context.globalState.update('amypo.lastDeepLink', { uri: uriKey, time: Date.now() });

				if (!allocation_id || !token || !normalizedServer) {
					console.error('[Amypo] ERROR: Missing or invalid required params! allocation_id, token, and valid server_type (development or production) are required.');
					vscode.window.showErrorMessage('Amypo: Invalid deep link — allocation_id, token, and a valid server_type (development or production) are required.');
					return;
				}

				server_type = normalizedServer;
				API_URL = getApiUrl(server_type);
				await context.globalState.update('amypo.serverType', server_type);

				console.log('[Amypo] All params valid — starting test...');

				try {
					vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
					vscode.commands.executeCommand(`${EduViewProvider.viewType}.focus`);
					// 🍏 macOS: Enter full screen by default when test starts
					if (process.platform === 'darwin') {
						const config = vscode.workspace.getConfiguration('window');
						const originalDimensions = config.inspect('newWindowDimensions')?.globalValue;
						await context.globalState.update('amypo.originalDimensions', originalDimensions);
						await config.update('newWindowDimensions', 'fullscreen', vscode.ConfigurationTarget.Global);
						vscode.commands.executeCommand('workbench.action.enterFullScreen');
					}
				} catch { }

				getTestDetails(allocation_id, test_type, token, module_id);
	};

	const STATIC_ALLOCATION_ID = 7614;
	const STATIC_TEST_TYPE = 0;
	const STATIC_TOKEN = '397703|5wB96XGC6jKvxHT7adagZAV78EUpAVvRkl9QW4od041b55a3';
	const STATIC_MODULE_ID = 2124;

	//  State
	let currentAllocationData: any = null;
	let currentProjectPath: string | null = null;
	let currentRepoUrl: string | null = null;
	let currentProjectType: 'react' | 'reactspring' | 'spring' | 'selenium' = 'spring';
	// Test state for API synchronization
	let activeTestType: number = 0;
	let activeModuleId: number = 0;
	let activeToken: string = '';
	let activeQuestionDatas: any[] = [];
	let lastVerificationResult: any = null;
	let activeAllocation: any = context.globalState.get<any>('amypo.testDetails')?.allocation ?? null;
	let testStartTime = Date.now();
	let isExiting = false;

	//  Exit
	const callMurugaExit = () => {
		console.log('exit button is clicked');
		vscode.window.showInformationMessage('Amypo: Exit logic triggered.');
	};

	//  Helpers
	const openFolderWithoutReload = (projectPath: string) => {
		const folderUri = vscode.Uri.file(projectPath);

		// Get total number of existing folders to replace them all
		const currentFoldersCount = vscode.workspace.workspaceFolders?.length ?? 0;

		// Replace the entire workspace with the current project folder
		vscode.workspace.updateWorkspaceFolders(
			0,
			currentFoldersCount,
			{ uri: folderUri, name: "Amypo Project" }
		);

		console.log('[Amypo] Workspace folder updated:', projectPath);
	};

	// The project is cloned with --depth 1 for speed. Once the folder is open, fetch the
	// remaining history in the background so Git Graph shows older commits.
	// Runs in the extension host that owns the opened folder (the restore path), since
	// updateWorkspaceFolders restarts the host and would kill a process started before it.
	let unshallowInProgress = false;
	const unshallowRepoInBackground = (projectPath: string | null): void => {
		if (!projectPath || unshallowInProgress || !fs.existsSync(path.join(projectPath, '.git'))) {
			return;
		}
		unshallowInProgress = true;
		void (async () => {
			try {
				const { stdout } = await execAsync('git rev-parse --is-shallow-repository', { cwd: projectPath });
				if (stdout.trim() !== 'true') {
					return;
				}
				// origin may be stored without the token (private repo), so fetch from the authenticated URL
				const { stdout: originUrl } = await execAsync('git remote get-url origin', { cwd: projectPath });
				const fetchUrl = injectToken(originUrl.trim(), GITHUB_TOKEN);
				console.log('[Amypo] Shallow clone detected — fetching full history in background…');
				await execAsync(
					`git fetch --unshallow --no-tags "${fetchUrl}" "+refs/heads/*:refs/remotes/origin/*"`,
					{ cwd: projectPath, timeout: 120000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }
				);
				console.log('[Amypo] Full Git history fetched.');
			} catch (err: any) {
				console.warn('[Amypo] Background unshallow failed:', redactToken(err?.stderr ?? err?.message));
			} finally {
				unshallowInProgress = false;
			}
		})();
	};

	// Inject a token into a GitHub HTTPS URL
	const injectToken = (url: string, token: string): string => {
		if (!url || !token || url.includes('@')) {
			return url;
		}
		try {
			return url.replace('https://', `https://${token}@`);
		} catch {
			return url;
		}
	};

	// Return template repo URL for a given language ID
	const getTemplateUrl = (langId: number | undefined): string | null => {
		switch (langId) {
			case 1002: return GIT_URL + 'amypo-react-template.git';
			case 1003: return GIT_URL + 'amypo-spring-template.git';
			case 1004: return GIT_URL + 'amypo-fullstack-template.git';
			case 1005: return GIT_URL + 'amypo-selenium-template.git';
			default: return null;
		}
	};

	// Check whether a remote Git repo is accessible
	const checkRepoExists = async (url: string): Promise<boolean> => {
		try {
			await execAsync(`git ls-remote "${injectToken(url, GITHUB_TOKEN)}"`);
			return true;
		} catch {
			console.warn(`[Amypo] Repo not found or inaccessible: ${url}`);
			return false;
		}
	};

	/**
	 * saveAmypoState — Synchronizes test metadata (timer, status, etc.) with Amypo server.
	 * Mirror of the user's save_datas logic.
	 */
	const saveAmypoState = async (exit_reason: string = 'auto') => {
		console.log('activeAllocation', activeAllocation);
		console.log('activeQuestionDatas', activeQuestionDatas);
		console.log('activeTestType', activeTestType);
		console.log('activeModuleId', activeModuleId);
		console.log('activeToken', activeToken);
		console.log('testStartTime', testStartTime);
		console.log('exit_reason', exit_reason);
		console.log('testStartTime', testStartTime);

		if (!activeAllocation || activeQuestionDatas.length === 0) {
			return;
		}

		console.log('[Amypo] Syncing state to server…');

		const qindex = 0; // Assuming first question for now as per extension context
		const question = activeQuestionDatas[qindex];
		const now = Date.now();
		const testTimer = Math.floor((now - testStartTime) / 1000);

		const payload: any = {
			save_type: 1, // Default to auto/manual
			allocate_id: parseInt(activeAllocation.id),
			test_type: activeTestType,
			module_id: activeModuleId,
			questionId: question.id,
			type: question.type,
			course_allocation_id: activeAllocation.allocation_id,
			topic_id: activeAllocation.topic_id,
			db: activeAllocation.db,
			topic_test_id: activeAllocation.topic_id || activeAllocation.test_id,

			solution: '', // Code is in Git
			sub_solutions: null,
			question_timer: testTimer,
			run_count: 0,
			deb_count: 0,
			opt_count: 0,
			verify_count: 0,
			compile_id: 0,
			error: [],

			timer: testTimer,
			tab_switched: 0,
		};

		// Add exit reason if applicable
		if (['manual', 'tabswitch', 'timer'].includes(exit_reason)) {
			payload.exit_reason = exit_reason;
		}

		console.log('payload', payload);

		const endpoint = activeTestType === 2
			? `${API_URL}/sandbox/link_save`
			: `${API_URL}/sandbox/save`;

		try {
			// Using activeToken which was used during activation
			const resp = await jsonsubmitData(payload, endpoint, 0, activeToken);
			console.log('[Amypo Server Sync] response:', resp);

			if (resp?.status === 200) {
				console.log('[Amypo Server Sync] Metadata saved successfully.');
			}
		} catch (error) {
			console.error('[Amypo Server Sync] Error:', error);
		}
	};

	// GitHub Repo Creation
	const createGithubRepo = async (
		owner: string,
		name: string,
		token: string
	): Promise<boolean> => {
		try {
			console.log(`[Amypo] Creating GitHub repo: ${owner}/${name}`);

			let userResp;
			try {
				userResp = await axios.get('https://api.github.com/user', {
					headers: {
						Authorization: `token ${token}`,
						Accept: 'application/vnd.github.v3+json',
					},
					timeout: 10000,
				});
			} catch (netErr: any) {
				console.warn('[Amypo] GitHub user lookup hiccup, retrying in 1.5s...', netErr.message);
				await new Promise(r => setTimeout(r, 1500));
				userResp = await axios.get('https://api.github.com/user', {
					headers: {
						Authorization: `token ${token}`,
						Accept: 'application/vnd.github.v3+json',
					},
					timeout: 15000,
				});
			}
			const authenticatedUser: string = userResp.data.login;
			console.log(`[Amypo] Authenticated GitHub user: ${authenticatedUser}`);

			const isPersonal = authenticatedUser.toLowerCase() === owner.toLowerCase();
			const endpoint = isPersonal
				? 'https://api.github.com/user/repos'
				: `https://api.github.com/orgs/${owner}/repos`;

			await axios.post(
				endpoint,
				{ name, private: true },
				{
					headers: {
						Authorization: `token ${token}`,
						Accept: 'application/vnd.github.v3+json',
					},
					timeout: 15000,
				}
			);

			console.log(`[Amypo] Repo ${owner}/${name} created. Waiting for GitHub to initialise…`);
			await new Promise(resolve => setTimeout(resolve, 1000));
			return true;

		} catch (err: any) {
			if (err.response?.status === 422) {
				console.log(`[Amypo] Repo ${owner}/${name} already exists.`);
				return true;
			}
			console.error('[Amypo] Repo creation failed:', err.response?.data ?? err.message);
			return false;
		}
	};


	// Show / update / hide the "Initialising project…" popup loader in the question panel
	const setInitLoader = (show: boolean, message?: string): void => {
		eduViewProvider.postMessage({ state: 'initProgress', show, message });
	};

	// Clone & Open Repository
	const cloneAndOpenRepo = async (
		repoUrl: string | null | undefined,
		testId: any,
		langId?: number
	): Promise<void> => {
		setInitLoader(true, 'Checking your repository…');
		// ✅ Combined Security Solution
		// 1. Hidden directory in AppData so students can't easily find it
		const parentPath = path.join(process.env.LOCALAPPDATA || os.homedir(), 'amypo', 'workspace');

		// Extract repository name from URL (preventing nested github.com/owner directories)
		let sanitizedFolderName = 'project';
		if (repoUrl) {
			const cleanUrl = String(repoUrl).replace(/\/+$/, '').replace(/\.git$/i, '');
			sanitizedFolderName = cleanUrl.split('/').pop() || 'project';
		}
		sanitizedFolderName = sanitizedFolderName.replace(/[:*?"<>|]/g, '_');

		const projectPath = path.join(parentPath, sanitizedFolderName);

		let finalUrl = repoUrl ?? null;
		let isTemplate = false;

		console.log('repoUrl for project path');

		if (finalUrl) {
			const exists = await checkRepoExists(finalUrl);
			if (!exists) {
				console.log('[Amypo] Primary repo missing, falling back to template. langId:', langId);
				finalUrl = getTemplateUrl(langId);
				isTemplate = !!finalUrl;
			}
		} else {
			console.log('[Amypo] No primary repo URL, using template. langId:', langId);
			finalUrl = getTemplateUrl(langId);
			isTemplate = !!finalUrl;
		}

		if (!finalUrl) {
			console.error('[Amypo] No repository URL or valid template found for cloning.');
			return;
		}

		currentRepoUrl = isTemplate ? (repoUrl ?? null) : finalUrl;

		if (langId === 1002) {
			currentProjectType = 'react';
		} else if (langId === 1004) {
			currentProjectType = 'reactspring';
		} else if (langId === 1005) {
			currentProjectType = 'selenium';
		} else {
			currentProjectType = 'spring';
		}

		currentProjectPath = projectPath;

		const authenticatedCloneUrl = injectToken(finalUrl, GITHUB_TOKEN);
		console.log('[Amypo] cloneAndOpenRepo →', {
			url: authenticatedCloneUrl.replace(GITHUB_TOKEN, '***'),
			testId,
			projectPath: '[REDACTED]',
		});

		// Delete if already cloned to ensure a fresh state
		if (fs.existsSync(projectPath)) {
			console.log('[Amypo] Project folder exists — deleting for fresh clone.');
			try {
				await fs.promises.rm(projectPath, { recursive: true, force: true });
			} catch (err) {
				console.error('[Amypo] Error deleting existing folder:', err);
			}
		}

		await fs.promises.mkdir(parentPath, { recursive: true });

		try {
			await execAsync('git --version');
		} catch (error) {
			vscode.window.showErrorMessage(`Amypo: Git is not installed. Please install Git and try again. ${error}`);
			return;
		}

		vscode.window.setStatusBarMessage('$(sync~spin) Amypo: Initialising project…', 30000);
		setInitLoader(true, 'Downloading project files…');

		try {
			const MAX_CLONE_RETRIES = 3;
			let cloneSuccess = false;
			let lastCloneError: any = null;

			for (let attempt = 1; attempt <= MAX_CLONE_RETRIES; attempt++) {
				try {
					if (attempt > 1) {
						console.warn(`[Amypo] Retrying clone (attempt ${attempt}/${MAX_CLONE_RETRIES}) after network hiccup...`);
						vscode.window.setStatusBarMessage(`$(sync~spin) Amypo: Network hiccup, retrying clone (${attempt}/${MAX_CLONE_RETRIES})…`, 15000);

						if (fs.existsSync(projectPath)) {
							try {
								await fs.promises.rm(projectPath, { recursive: true, force: true });
							} catch (rmErr) {
								console.warn('[Amypo] Error cleaning partial folder before retry:', rmErr);
							}
						}
						// Exponential backoff: 2s on attempt 2, 4s on attempt 3
						await new Promise(res => setTimeout(res, attempt * 1500));
					}

					console.log(`[Amypo] Cloning (attempt ${attempt}/${MAX_CLONE_RETRIES}): ${authenticatedCloneUrl.replace(GITHUB_TOKEN, '***')}`);

					// Prefer shallow clone for speed and lower bandwidth; fallback to standard clone on last retry if needed.
					// Templates are always cloned in full: they get pushed into a new empty student repo, and a
					// shallow clone of a multi-commit template is rejected there ("did not receive expected object").
					const cloneCmd = attempt < MAX_CLONE_RETRIES && !isTemplate
						? `git clone --depth 1 --single-branch "${authenticatedCloneUrl}" "${projectPath}"`
						: `git clone "${authenticatedCloneUrl}" "${projectPath}"`;

					await execAsync(cloneCmd, { cwd: parentPath });
					cloneSuccess = true;
					break;
				} catch (cloneErr: any) {
					lastCloneError = cloneErr;
					const msg = redactToken(cloneErr.stderr ?? cloneErr.message);
					console.warn(`[Amypo] Clone attempt ${attempt} failed:`, msg);

					if (attempt < MAX_CLONE_RETRIES && fs.existsSync(projectPath)) {
						try {
							await fs.promises.rm(projectPath, { recursive: true, force: true });
						} catch (rmErr) {
							// ignore
						}
					}
				}
			}

			if (!cloneSuccess) {
				throw lastCloneError || new Error('Failed to clone repository after multiple attempts.');
			}

			// git clone stores the URL it was given (with the token) as origin in .git/config — replace it right away
			await execAsync(`git remote set-url origin "${finalUrl}"`, { cwd: projectPath });

			if (isTemplate && repoUrl) {
				setInitLoader(true, 'Setting up your repository…');
				const parts = repoUrl.replace('https://github.com/', '').split('/');
				const [owner, repoName] = parts;

				if (owner && repoName) {
					const created = await createGithubRepo(owner, repoName.replace('.git', ''), GITHUB_TOKEN);
					if (!created) {
						vscode.window.showErrorMessage(`Amypo: Could not create GitHub repository ${owner}/${repoName}`);
						return;
					}
				}

				// origin keeps the plain URL; the token is only passed on each push/pull command.
				// No `push -u`: it would store the token URL as the branch upstream in .git/config.
				const authenticatedPushUrl = injectToken(repoUrl, GITHUB_TOKEN);
				console.log(`[Amypo] Re-pointing template remote → ${repoUrl}`);
				await execAsync(`git remote set-url origin "${repoUrl}"`, { cwd: projectPath });

				try {
					await execAsync(`git push "${authenticatedPushUrl}" main`, { cwd: projectPath });
					console.log('[Amypo] Template pushed to new repo successfully.');
				} catch (pushErr: any) {
					console.warn('[Amypo] Initial push attempt 1 failed, retrying in 2s:', redactToken(pushErr.stderr ?? pushErr.message));
					await new Promise(r => setTimeout(r, 2000));
					try {
						await execAsync(`git push "${authenticatedPushUrl}" main`, { cwd: projectPath });
						console.log('[Amypo] Template pushed to new repo successfully on retry.');
					} catch (pushErr2: any) {
						console.warn('[Amypo] Initial push failed after retry:', redactToken(pushErr2.stderr ?? pushErr2.message));
					}
				}

			} else {
				await execAsync(`git remote set-url origin "${finalUrl}"`, { cwd: projectPath });
			}

			vscode.window.showInformationMessage('Amypo: Project initialised successfully!');
			setInitLoader(true, 'Opening project…');

			// Save ALL state before updateWorkspaceFolders (which restarts the extension host)
			await context.globalState.update('amypo.testStarted', true);
			await context.globalState.update('amypo.allocationData', currentAllocationData);
			await context.globalState.update('amypo.projectPath', projectPath);
			await context.globalState.update('amypo.repoUrl', currentRepoUrl);
			await context.globalState.update('amypo.projectType', currentProjectType);
			await context.globalState.update('amypo.token', activeToken);
			await context.globalState.update('amypo.serverType', server_type);
			await context.globalState.update('amypo.lastTest', {
				allocation_id: activeAllocation?.id ?? activeAllocation?.allocation_id ?? currentAllocationData?.allocation_id,
				test_type: activeTestType,
				module_id: activeModuleId
			});

			// No need to read from cachedQuestion here as it's already set in getTestDetails
			// or activation. But ensuring token is up to date.
			await context.globalState.update('amypo.token', activeToken);
			console.log('[Amypo] State saved to globalState before workspace change.');

			openFolderWithoutReload(projectPath);

			// 🔒 Security: Lock the workspace folder so it can't be opened in other apps
			await lockWorkspaceFolder(projectPath, parentPath);

			// 🔒 Start monitoring for external access to the project folder
			await startAssessmentLockdown(projectPath);

		} catch (err: any) {
			console.error('[Amypo] Initialisation error:', redactToken(err.stderr ?? err.message));
			const errMsg = redactToken(err.stderr ?? err.message ?? 'unknown error');
			setInitLoader(false);
			const choice = await vscode.window.showErrorMessage(
				`Amypo: Setup failed — ${errMsg}`,
				'Retry Setup'
			);
			if (choice === 'Retry Setup') {
				await cloneAndOpenRepo(repoUrl, testId, langId);
			}
		}
	};

	// 🔒 Security: Lock workspace folder — hide it and restrict NTFS permissions
	// 🔒 Security: Lock workspace folder — hide it and restrict NTFS/Posix permissions
	const lockWorkspaceFolder = async (projectPath: string, parentPath: string): Promise<void> => {
		try {
			if (process.platform === 'win32') {
				// Layer 1: Mark parent workspace dir as Hidden + System (invisible in File Explorer)
				await execAsync(`attrib +h +s "${parentPath}"`);

				// Layer 2: Mark the project folder as Hidden + System
				await execAsync(`attrib +h +s "${projectPath}"`);

				// Layer 3: Restrict NTFS permissions
				// Disable inherited permissions, then grant only the current user + SYSTEM full control
				// This prevents other Windows accounts on the same machine from accessing it
				const username = process.env.USERDOMAIN
					? `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
					: (process.env.USERNAME || '');

				if (username) {
					await execAsync(`icacls "${projectPath}" /inheritance:d /Q`);
					await execAsync(`icacls "${projectPath}" /remove "Users" /Q`);
					await execAsync(`icacls "${projectPath}" /grant:r "${username}:(OI)(CI)F" /Q`);
					await execAsync(`icacls "${projectPath}" /grant:r "NT AUTHORITY\\SYSTEM:(OI)(CI)F" /Q`);
				}
			} else {
				// Layer 1: Hide parent directory (e.g. ~/amypo) via .hidden
				const amypoRoot = path.join(os.homedir(), 'amypo');
				const homeHiddenFile = path.join(os.homedir(), '.hidden');
				if (fs.existsSync(amypoRoot)) {
					let hiddenContent = '';
					if (fs.existsSync(homeHiddenFile)) {
						hiddenContent = fs.readFileSync(homeHiddenFile, 'utf8');
					}
					if (!hiddenContent.includes('amypo')) {
						fs.appendFileSync(homeHiddenFile, 'amypo\n');
					}
				}

				// Layer 2: Hide project folder via .hidden in parentPath
				const parentHiddenFile = path.join(parentPath, '.hidden');
				const projectFolderName = path.basename(projectPath);

				let parentHiddenContent = '';
				if (fs.existsSync(parentHiddenFile)) {
					parentHiddenContent = fs.readFileSync(parentHiddenFile, 'utf8');
				}
				if (!parentHiddenContent.includes(projectFolderName)) {
					fs.appendFileSync(parentHiddenFile, projectFolderName + '\n');
				}

				// Layer 3: Restrict permissions to owner only (rwx------)
				await execAsync(`chmod 700 "${projectPath}"`);
				await execAsync(`chmod 700 "${parentPath}"`);
				if (fs.existsSync(amypoRoot)) {
					await execAsync(`chmod 700 "${amypoRoot}"`);
				}
			}

			console.log('[Amypo Security] Workspace folder locked and hidden.');
		} catch (err) {
			console.warn('[Amypo Security] Could not fully lock workspace folder:', err);
		}
	};


	// Security: Monitor for File Explorer or other editors accessing the project folder
	let _monitorInterval: ReturnType<typeof setInterval> | null = null;
	let _windowsMonitor: WindowsMonitor | null = null;

	const stopFolderAccessMonitor = (): void => {
		if (_monitorInterval) { clearInterval(_monitorInterval); _monitorInterval = null; }
		_windowsMonitor?.stop();
		_windowsMonitor = null;
	};
	context.subscriptions.push({ dispose: stopFolderAccessMonitor });


	const startFolderAccessMonitor = (projectPath: string): void => {
		if (process.platform !== 'win32' && process.platform !== 'linux' && process.platform !== 'darwin') { return; }
		stopFolderAccessMonitor();

		const parentPath = path.dirname(projectPath); // amypo/workspace
		const grandparentPath = path.dirname(parentPath); // amypo
		const currentPid = process.pid;
		const parentPid = process.ppid;
		const appRootNorm = vscode.env.appRoot.toLowerCase().replace(/[\\/]resources[\\/]app$/i, '');

		let handlingViolations = false;
		const handleViolations = async (violations: string[]): Promise<void> => {
			if (violations.length === 0 || isExiting || handlingViolations) { return; }
			handlingViolations = true;
			try {
				const offenderNames = [...new Set(violations.map(v => v.split('|')[0]))].join(', ');
				const offenders = violations
					.map(v => { const [name, pid] = v.split('|'); return { name, pid: parseInt(pid) }; })
					.filter(o => o.pid > 0);

				console.warn(`[Amypo Security] Assessment folder exposed in: ${offenderNames}`);

				// Kill immediately
				for (const offender of offenders) {
					if (offender.pid > 0) {
						if (offender.name.toLowerCase().includes('finder')) {
							continue;
						}
						await killProcess(offender.pid);
					}
				}

				// Show warning to student and close AmypoCoder
				vscode.window.showWarningMessage(
					`⚠️ "${offenderNames}" is not allowed during assessment. AmypoCoder is closing to protect exam integrity.`,
					{ modal: false }
				);

				// Log it silently
				console.log(`[Amypo Security] Blocked and killed: ${offenderNames}. Exiting AmypoCoder...`);

				// Exit and save progress
				await doExitAndSave();
			} catch (err: any) {
				console.warn('[Amypo Security] Violation handling error:', err?.message?.substring(0, 100));
			} finally {
				handlingViolations = false;
			}
		};

		if (process.platform === 'win32') {
			// A single long-running helper does the checks, see WindowsMonitor
			_windowsMonitor = new WindowsMonitor({
				script: createMonitorScript(),
				args: ['-ProjectPath', projectPath, '-AppRoot', appRootNorm, '-SelfPid', String(currentPid), '-ParentPid', String(parentPid)],
				onViolations: violations => { void handleViolations(violations); }
			});
			_windowsMonitor.start();
			return;
		}

		let monitorTickRunning = false;
		const runMonitorTick = async () => {
			if (isExiting || monitorTickRunning) { return; }
			monitorTickRunning = true;
			try {
				let violations: string[] = [];

				if (process.platform === 'linux') {
					// 🐧 Linux Native Scanner
					const selfPid = process.pid;
					const parentPid = process.ppid;
					const projectPathLower = projectPath.toLowerCase();
					const parentPathLower = parentPath.toLowerCase();
					const grandparentPathLower = grandparentPath.toLowerCase();

					const suspects = [
						"code", "cursor", "sublime", "atom", "idea", "webstorm", "pycharm", "rider",
						"vim", "nvim", "emacs", "nano", "nautilus", "dolphin", "nemo", "caja",
						"thunar", "pcmanfm", "spyder",
						"cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "interpreter", "mentat", "swe-agent", "antigravity", "antigravity ide", "antigravity-ide",
						"flameshot", "spectacle", "gnome-screenshot", "xfce4-screenshooter", "ksnip"
					];

					const ignoredProcessNames = [
						"java", "javaw", "mvn", "javac", "make", "gcc", "g++", "clang",
						"cursoruiviewservice", "xcode", "fileproviderd", "nanoregistryd",
						// macOS system daemons containing "code" in their name (e.g. passcode → code)
						"passcodesettingssubscriber", "passcodesubscriber",
						"codeassist", "codecoverageextractor"
					];

					const pids = fs.readdirSync('/proc').filter(name => /^\d+$/.test(name));
					const ppidMap = new Map<number, number>();
					const ancestors = new Set<number>([selfPid, parentPid]);

					// Build parent-child relationships for all system processes
					for (const pidStr of pids) {
						const pid = parseInt(pidStr, 10);
						try {
							const statStr = fs.readFileSync(path.join('/proc', pidStr, 'stat'), 'utf8');
							const lastParenIdx = statStr.lastIndexOf(')');
							if (lastParenIdx !== -1) {
								const fieldsAfterName = statStr.substring(lastParenIdx + 2).split(' ');
								const ppid = parseInt(fieldsAfterName[1], 10);
								if (!isNaN(ppid)) {
									ppidMap.set(pid, ppid);
								}
							}
						} catch {
							// Process exited or permission denied
						}
					}

					// Build complete descendants tree starting ONLY from our selfPid and parentPid
					// This ensures we ONLY ignore helper processes of our OWN specific VS Code window,
					// and will correctly flag any separate unauthorized VS Code windows (even if they
					// use the same binary).
					let addedAny = true;
					while (addedAny) {
						addedAny = false;
						for (const pidStr of pids) {
							const pid = parseInt(pidStr, 10);
							if (ancestors.has(pid)) {
								continue;
							}
							const ppid = ppidMap.get(pid);
							if (ppid && ancestors.has(ppid)) {
								ancestors.add(pid);
								addedAny = true;
							}
						}
					}

					// Helper check to see if a process belongs to our specific VS Code window instance
					const isVsCodeProcessTree = (pid: number): boolean => {
						return ancestors.has(pid);
					};

					// Find violations
					for (const pidStr of pids) {
						const pid = parseInt(pidStr, 10);
						if (isVsCodeProcessTree(pid)) {
							continue;
						}

						let cmdline = '';
						let processName = '';
						try {
							const cmdlineBuf = fs.readFileSync(path.join('/proc', pidStr, 'cmdline'));
							cmdline = cmdlineBuf.toString().replace(/\0/g, ' ').trim();
							const firstArg = cmdline.split(' ')[0] || '';
							processName = path.basename(firstArg).toLowerCase();
						} catch {
							continue;
						}

						if (!cmdline) {
							continue;
						}

						const cmdlineLower = cmdline.toLowerCase();

						// Ignore shells and compilers/runtimes
						if (ignoredProcessNames.some(name => processName.includes(name))) {
							continue;
						}

						// Block unauthorized editors/assistants unconditionally
						const isBlockedEditor = [
							"code", "cursor", "sublime", "sublime_text", "subl", "atom", "idea", "webstorm", "pycharm", "rider",
							"vim", "nvim", "emacs", "nano", "spyder",
							"cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "interpreter", "mentat", "swe-agent", "antigravity", "antigravity ide", "antigravity-ide",
							"flameshot", "spectacle", "gnome-screenshot", "xfce4-screenshooter", "ksnip"
						].some(editor => processName === editor);

						if (isBlockedEditor) {
							violations.push(`${processName}|${pid}|Unauthorized editor running`);
							continue;
						}

						const isSuspect = suspects.some(suspect => processName === suspect);

						// 1. Direct command line match
						const hasPathInCmd = cmdlineLower.includes(projectPathLower) || cmdlineLower.includes(parentPathLower) || cmdlineLower.includes(grandparentPathLower);
						if (hasPathInCmd && isSuspect) {
							violations.push(`${processName}|${pid}|Command line access`);
							continue;
						}

						// 2. Current Working Directory (CWD) match
						try {
							const cwdLink = fs.readlinkSync(path.join('/proc', pidStr, 'cwd'));
							const cwdLinkLower = cwdLink.toLowerCase();

							const matchesProject = cwdLinkLower.startsWith(projectPathLower);
							const matchesParent = cwdLinkLower === parentPathLower || cwdLinkLower.startsWith(parentPathLower + '/');
							const matchesGrandparent = cwdLinkLower === grandparentPathLower || cwdLinkLower.startsWith(grandparentPathLower + '/');
							if (matchesProject || matchesParent || matchesGrandparent) {
								if (isSuspect) {
									violations.push(`${processName}|${pid}|Access via current working directory`);
									continue;
								}
							}
						} catch { }

						// 3. Open File Descriptor match
						try {
							const fdDir = path.join('/proc', pidStr, 'fd');
							const fds = fs.readdirSync(fdDir);
							for (const fd of fds) {
								try {
									const linkTarget = fs.readlinkSync(path.join(fdDir, fd));
									const linkTargetLower = linkTarget.toLowerCase();

									const matchesProject = linkTargetLower.startsWith(projectPathLower);
									const matchesParent = linkTargetLower === parentPathLower || linkTargetLower.startsWith(parentPathLower + '/');
									const matchesGrandparent = linkTargetLower === grandparentPathLower || linkTargetLower.startsWith(grandparentPathLower + '/');
									if (matchesProject || matchesParent || matchesGrandparent) {
										// Flag suspect processes
										if (isSuspect) {
											violations.push(`${processName}|${pid}|Access via open file descriptor`);
											break;
										}
									}
								} catch { }
							}
						} catch { }
					}
				} else if (process.platform === 'darwin') {
					// 🍏 macOS Native Scanner
					const selfPid = process.pid;
					const parentPid = process.ppid;
					const projectPathLower = projectPath.toLowerCase();
					const parentPathLower = parentPath.toLowerCase();
					const grandparentPathLower = grandparentPath.toLowerCase();

					const suspects = [
						"code", "cursor", "sublime", "atom", "idea", "webstorm", "pycharm", "rider",
						"gedit", "kate", "vim", "nvim", "emacs", "nano", "spyder",
						"cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "interpreter", "mentat", "swe-agent", "antigravity", "antigravity ide", "antigravity-ide",
						"flameshot", "spectacle", "gnome-screenshot", "xfce4-screenshooter", "ksnip"
					];

					const ignoredProcessNames = [
						"java", "javaw", "mvn", "javac", "make", "gcc", "g++", "clang",
						// macOS system security daemons — safe to ignore
						"codesigninghelper", "codesign", "securityd", "trustd",
						// macOS False positives due to keywords "cursor" and "code"
						"cursoruiviewservice", "xcode", "fileproviderd", "nanoregistryd",
						// macOS system daemons containing "code" in their name (e.g. passcode → code)
						"passcodesettingssubscriber", "passcodesubscriber",
						"codeassist", "codecoverageextractor"
					];

					// Close Finder windows cleanly via AppleScript
					try {
						const closeFinderAppleScript = `
							tell application "Finder"
								set theWindows to every window
								repeat with win in theWindows
									try
										set winPath to POSIX path of (target of win as alias)
										if winPath contains "${projectPath}" or winPath contains "${parentPath}" then
											close win
										end if
									end try
								end repeat
							end tell
						`;
						await execAsync(`osascript -e '${closeFinderAppleScript.replace(/'/g, "'\\''")}'`);
					} catch (e) { }

					try {
						// Use -ww for unlimited width to prevent path truncation
						const { stdout } = await execAsync('ps -axww -o pid=,ppid=,args=');
						if (stdout) {
							const lines = stdout.split('\n');
							const ppidMap = new Map<number, number>();
							const processInfo: { pid: number; processName: string; cmdline: string }[] = [];
							const ancestors = new Set<number>([selfPid, parentPid]);

							// macOS app bundle patterns for blocked editors
							// These match the .app directory name in the full command path
							const blockedAppBundles = [
								"visual studio code", "cursor", "sublime text", "atom",
								"intellij idea", "webstorm", "pycharm", "rider",
								"macvim", "textmate", "bbedit", "nova",
								"cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "antigravity", "antigravity ide", "antigravity-ide",
								"obs", "snagit"
							];

							for (const line of lines) {
								const trimmed = line.trim();
								if (!trimmed) { continue; }
								const match = trimmed.match(/^(\d+)\s+(\d+)\s+(.*)$/);
								if (match) {
									const pid = parseInt(match[1], 10);
									const ppid = parseInt(match[2], 10);
									const cmdline = match[3].trim();

									// Extract process name from the full executable path
									// Handle macOS .app bundles: /Applications/App Name.app/.../Binary Name
									// Find the .app bundle name first, then fall back to last path component before args
									let processName = '';
									const appMatch = cmdline.match(/\/([^/]+)\.app\//i);
									if (appMatch) {
										processName = appMatch[1].toLowerCase();
									} else {
										// For non-.app executables, extract the first path argument
										// Match a path starting with / up to the first space that's followed by a dash or end
										const pathMatch = cmdline.match(/^(\/\S+)/);
										if (pathMatch) {
											processName = path.basename(pathMatch[1]).toLowerCase();
										} else {
											const tokens = cmdline.split(/\s+/);
											processName = path.basename(tokens[0] || '').toLowerCase();
										}
									}

									if (!isNaN(pid) && !isNaN(ppid)) {
										ppidMap.set(pid, ppid);
										processInfo.push({
											pid,
											processName,
											cmdline
										});
									}
								}
							}

							let addedAny = true;
							while (addedAny) {
								addedAny = false;
								for (const info of processInfo) {
									if (ancestors.has(info.pid)) { continue; }
									const ppid = ppidMap.get(info.pid);
									if (ppid && ancestors.has(ppid)) {
										ancestors.add(info.pid);
										addedAny = true;
									}
								}
							}

							const isVsCodeProcessTree = (pid: number): boolean => {
								return ancestors.has(pid);
							};

							// Check open files in project folder via lsof (recursive)
							let lsofPids: number[] = [];
							try {
								const { stdout: lsofOut } = await execAsync(`lsof -t +D "${projectPath}"`);
								if (lsofOut) {
									lsofPids = lsofOut.split('\n')
										.map(p => parseInt(p.trim(), 10))
										.filter(p => !isNaN(p) && p > 0);
								}
							} catch (e) {
								// lsof exits with 1 if no matches are found
							}
							const lsofPidSet = new Set(lsofPids);

							for (const info of processInfo) {
								if (isVsCodeProcessTree(info.pid)) { continue; }
								if (info.pid <= 0) { continue; }

								const { pid, processName, cmdline } = info;
								const cmdlineLower = cmdline.toLowerCase();

								// Force skip our own process trees
								if (processName.includes('amypocoder')) {
									continue;
								}

								if (ignoredProcessNames.some(name => processName.includes(name))) {
									continue;
								}

								// Check 1: blocked by process name (basename of executable)
								const isBlockedByName = [
									"code", "cursor", "sublime", "sublime_text", "subl", "atom", "idea", "webstorm", "pycharm", "rider",
									"gedit", "kate", "vim", "nvim", "emacs", "nano", "spyder",
									"cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "interpreter", "mentat", "swe-agent", "antigravity", "antigravity ide", "antigravity-ide",
									"flameshot", "spectacle", "gnome-screenshot", "xfce4-screenshooter", "ksnip"
								].some(editor => processName === editor);

								// Check 2: blocked by macOS .app bundle name in full command line
								const isBlockedByAppBundle = blockedAppBundles.some(bundle => cmdlineLower.includes(bundle));

								// Skip our own Amypo Coder instance by checking appRoot in cmdline
								if ((isBlockedByName || isBlockedByAppBundle) && cmdlineLower.includes(appRootNorm)) {
									continue;
								}

								if (isBlockedByName || isBlockedByAppBundle) {
									violations.push(`${processName}|${pid}|Unauthorized editor running`);
									continue;
								}

								const isSuspect = suspects.some(suspect => processName === suspect);
								const hasPathInCmd = cmdlineLower.includes(projectPathLower) || cmdlineLower.includes(parentPathLower) || cmdlineLower.includes(grandparentPathLower);
								const hasLsofAccess = lsofPidSet.has(pid);

								// Only flag if it's explicitly a suspect process
								if (hasLsofAccess && isSuspect) {
									violations.push(`${processName}|${pid}|Access via open file/folder (lsof)`);
									continue;
								}

								if (hasPathInCmd && isSuspect) {
									violations.push(`${processName}|${pid}|Command line access`);
									continue;
								}
							}
						}
					} catch (e) {
						console.warn('[Amypo Security] macOS ps/lsof execution failed:', e);
					}
				}

				await handleViolations(violations);

			} catch (err: any) {
				console.warn('[Amypo Security] Monitor tick error:', err?.message?.substring(0, 100));
			} finally {
				monitorTickRunning = false;
			}
		};

		// Run immediately, then every 10 seconds
		runMonitorTick();
		_monitorInterval = setInterval(runMonitorTick, 10000);
	};


	// API Calls

	const getNormalizedOS = (): string => {
		switch (process.platform) {
			case 'darwin':
				return 'macOs';
			case 'win32':
				return 'win32';
			case 'linux':
				return 'linux';
			default:
				return process.platform;
		}
	};

	const checkStoreInitialData = async (
		allocation_id: number,
		test_type: number,
		token: string,
		moduleId?: number
	): Promise<any> => {
		try {
			const payload = {
				allocate_id: allocation_id,
				preview: 0,
				test_type,
				module_id: moduleId ?? 0,
				ip: '',
				os: getNormalizedOS(),
				device: 'desktop',
				loc: '',
				browser: 'vscode',
				image_url: '',
			};



			const endpoint = test_type === 2
				? `${API_URL}/sandbox/check_store_initial_link_test_data`
				: `${API_URL}/sandbox/check_store_initial_data`;
			console.log('payload', payload, endpoint);

			const resp = await submitData(payload, endpoint, 0, token);
			console.log('[Amypo EduTech] checkStoreInitialData response:', resp);

			if (resp?.status !== 200 && resp?.status !== 201) {
				vscode.window.showErrorMessage('Amypo: Failed to store initial test data.');
				return null;
			}
			return resp;

		} catch (error) {
			console.error('[Amypo EduTech] checkStoreInitialData error:', error);
			vscode.window.showErrorMessage('Amypo: Network error while initialising test logging.');
			return null;
		}
	};

	const fetchQuestionById = async (
		questionId: number,
		test_type: number,
		moduleId: number,
		token: string
	): Promise<any> => {
		try {
			const payload = {
				allocate_id: activeAllocation?.id ?? currentAllocationData?.id ?? 0,
				preview: 0,
				test_type,
				module_id: moduleId,
				questionId,
				course_allocation_id: activeAllocation?.allocation_id ?? currentAllocationData?.allocation_id ?? 0,
				db: activeAllocation?.db ?? currentAllocationData?.db ?? 'link_test',
				topic_test_id: activeAllocation?.topic_id ?? currentAllocationData?.topic_id ?? activeAllocation?.test_id ?? currentAllocationData?.test_id ?? 0,
			};

			const endpoint = test_type === 2
				? `${API_URL}/sandbox/link_test_fetchbyid`
				: `${API_URL}/sandbox/fetchbyid`;

			const resp = await submitData(payload, endpoint, 0, token);
			console.log('[Amypo EduTech] fetchQuestionById response:', resp);

			if ((resp?.status === 200 || resp?.status === 201) && resp?.data !== null) {
				vscode.window.showInformationMessage(`Amypo: Question fetched! (ID: ${questionId})`);
				return resp.data;
			}

			vscode.window.showErrorMessage('Amypo: Failed to retrieve question details.');

		} catch (error) {
			console.error('[Amypo EduTech] fetchQuestionById error:', error);
			vscode.window.showErrorMessage('Amypo: Network error while fetching question.');
		}
		return null;
	};

	const getLanguageDetails = async (langIds: number[], token: string): Promise<any[]> => {
		try {
			const resp = await submitData({ langIds }, `${API_URL}/language_by_ids`, 0, token);

			if (resp?.status !== 200 || !resp?.data) {
				console.error('[Amypo EduTech] Failed to fetch language details.');
				return [];
			}

			console.log('[Amypo EduTech] Language details:', resp.data);
			return resp.data;

		} catch (error) {
			console.error('[Amypo EduTech] getLanguageDetails error:', error);
			return [];
		}
	};

	const getUserDetails = async (db?: string, token: string = ''): Promise<any> => {
		try {
			const endpoint = db === 'link_test'
				? `${API_URL}/sandbox/link_test_user_details`
				: `${API_URL}/sandbox/user_details`;

			const resp = await fetchData(endpoint, token);
			console.log('[Amypo] getUserDetails response:', resp);
			return resp?.data ?? resp;
		} catch (error) {
			console.error('[Amypo] getUserDetails error:', error);
			return null;
		}
	};

	const fetchGitDetails = async (token: string): Promise<void> => {
		try {
			const resp = await fetchData(`${API_URL}/sandbox/git_details`, token);
			console.log('[Amypo] Git details response:', resp);

			if (resp) {
				const { git_username, git_token } = resp;
				if (git_username && git_token) {
					GITHUB_TOKEN = git_token;
					GIT_URL = `https://github.com/${git_username}/`;
					console.log('[Amypo] Git credentials updated successfully for:', git_username);
				}
			}
		} catch (error) {
			console.error('[Amypo] Error fetching git details:', error);
		}
	};

	// Main: Get Test Details
	const getTestDetails = async (
		allocation_id: number,
		test_type: number,
		token: string,
		moduleId?: number
	): Promise<void> => {
		console.log('[Amypo EduTech] testdatails called:', token);

		try {
			vscode.window.setStatusBarMessage('$(sync~spin) Amypo: Fetching test details…', 10000);

			const payload: any = { allocate_id: allocation_id, test_type };
			if (moduleId) {
				payload.module_id = moduleId;
			}

			const endpoint = test_type === 2
				? `${API_URL}/sandbox/fetch_link_test_details`
				: `${API_URL}/sandbox/fetch_test_details`;

			console.log('[Amypo EduTech] Test details token:', token);

			const resp = await submitData(payload, endpoint, 0, token);
			console.log('[Amypo EduTech] Test details response:', resp);

			// Fetch Git details in parallel or sequence
			await fetchGitDetails(token);

			// Error: no data
			if (resp?.status !== 200 || !resp?.data) {
				try {
					await vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
				} catch { /* command not available */ }
				eduViewProvider.updateView({
					course_name: 'Error',
					module_name: 'Test Initialisation Failed',
					errorMessage: 'No test details found or unauthorised access.',
				}, () => { });
				return;
			}

			// Parse response
			const allocation = resp.data.allocation ?? {};
			const test = resp.data.test ?? {};
			const course_details = resp.data.couse_details ?? {};
			const topic_details = resp.data.topic_details ?? {};

			if (test_type == 1) {
				moduleId = test?.test_modules?.[0]?.id;
			}

			// Fetch user details separately if not in response
			let user_details = resp.data.user_details;
			if (!user_details) {
				console.log('[Amypo] user_details missing in response, fetching separately...');
				user_details = await getUserDetails(test_type === 2 ? 'link_test' : undefined, token);
			}

			// Process AI features
			let aiDebugerOptimizer = {
				debuger: false,
				optimizer: false,
				debuger_count: -1,
				optimizer_count: -1,
			};

			if (user_details?.ai_features !== null) {
				try {
					const ai_features = typeof user_details.ai_features === 'string'
						? JSON.parse(user_details.ai_features)
						: user_details.ai_features;

					aiDebugerOptimizer = {
						debuger: ai_features?.student?.ai_debugger ? false : true,
						optimizer: ai_features?.student?.ai_optimizer ? false : true,
						debuger_count: ai_features?.student?.ai_debugger || 0,
						optimizer_count: ai_features?.student?.ai_optimizer || 0,
					};
					console.log('[Amypo] AI Features processed:', aiDebugerOptimizer);
				} catch (e) {
					console.error('[Amypo] Error parsing ai_features:', e);
				}
			}
			await context.globalState.update('amypo.aiFeatures', aiDebugerOptimizer);

			// Cache full data for restoration
			await context.globalState.update('amypo.testDetails', resp.data);

			currentAllocationData = allocation;
			activeAllocation = allocation;
			activeTestType = test_type;
			activeModuleId = (allocation.module_id ? parseInt(allocation.module_id) : moduleId) ?? 0;
			activeToken = token;
			testStartTime = Date.now();

			console.log('[Amypo EduTech] Course:', course_details?.course_name);

			const extVersion = vscode.extensions.getExtension('AMYPO.amypo-question-latest')?.packageJSON?.version ?? '1.5.9';
			const courseInfo = {
				course_name: course_details?.course_name ?? 'N/A',
				topic_name: topic_details?.topic_name ?? 'N/A',
				module_name: (test_type === 0 ? test?.module_name : test?.testName) ?? 'N/A',
				course_type: course_details?.type ?? 0,
				test_type: test_type === 0 ? 'Practice' : 'Assessment',
				user_name: user_details?.name ?? user_details?.full_name ?? user_details?.first_name ?? 'Student',
				user_email: user_details?.email ?? 'N/A',
				user_roll_no: user_details?.roll_no ?? 'N/A',
				user_college: user_details?.college_name ?? 'N/A',
				user_department: user_details?.department_name ?? 'N/A',
				user_batch: user_details?.batch_name ?? 'N/A',
				user_section: user_details?.section_name ?? 'N/A',
				version: extVersion,
				storageUrl: getStorageUrl(server_type),
			};

			// Date validation
			const isAfterNow = (dateStr: any) => dateStr && new Date(dateStr.replace(' ', 'T')) > new Date();
			const isBeforeNow = (dateStr: any) => dateStr && new Date(dateStr.replace(' ', 'T')) < new Date();

			let errorMessage: string | null = null;
			if (isAfterNow(allocation?.course_start_date)) {
				errorMessage = 'This course has not started yet.';
			} else if (isBeforeNow(allocation?.course_end_date)) {
				errorMessage = 'This course has already expired.';
			} else if (isAfterNow(allocation?.topic_start_date)) {
				errorMessage = 'This topic has not started yet.';
			} else if (isBeforeNow(allocation?.topic_end_date)) {
				errorMessage = 'This topic has already expired.';
			}

			// Languages (Practice only)
			let languageNames: string[] = [];
			let allLangDetails: any[] = [];

			if (course_details?.language) {
				try {
					const langIds = JSON.parse(course_details.language);
					console.log('langIds', langIds);
					if (Array.isArray(langIds)) {
						allLangDetails = await getLanguageDetails(langIds, token);
						console.log('allLangDetails', allLangDetails);

						languageNames = allLangDetails.map(l => l.language_name ?? 'Unknown');
					}
				} catch (e) {
					console.error('[Amypo EduTech] Error parsing languages:', e);
				}
			}

			const finalCourseInfo = { ...courseInfo, languages: languageNames, errorMessage };

			// Save courseInfo for session restore after extension host restart
			await context.globalState.update('amypo.courseInfo', finalCourseInfo);

			// Update sidebar
			try {
				await vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
			} catch { /* command not available */ }

			eduViewProvider.updateView(finalCourseInfo, async () => {
				vscode.window.setStatusBarMessage('$(sync~spin) Amypo: Starting test…', 5000);
				eduViewProvider.postMessage({ state: 'loading' });

				const initResp = await checkStoreInitialData(allocation_id, test_type, token, moduleId);

				if (!initResp) {
					eduViewProvider.postMessage({ state: 'error', message: 'Failed to initialise test log.' });
					return;
				}

				// Resume timer if test was already in progress
				if (initResp.test_data?.time) {
					const elapsedSeconds = parseInt(initResp.test_data.time);
					testStartTime = Date.now() - (elapsedSeconds * 1000);
					console.log(`[Amypo] Resuming test timer from ${elapsedSeconds}s`);
				}

				// Cache test_data for restoration
				await context.globalState.update('amypo.testData', initResp.test_data);

				vscode.window.showInformationMessage('Amypo: Test started successfully!');

				const questionDatas: any[] = initResp.question_datas ?? [];
				activeQuestionDatas = questionDatas;
				await context.globalState.update('amypo.questionData', questionDatas);

				if (questionDatas.length === 0) {
					eduViewProvider.postMessage({ state: 'error', message: 'No questions allocated.' });
					return;
				}

				// Question stats
				let submitted = 0, saved = 0, attended = 0;
				questionDatas.forEach((q: any) => {
					if (q.solve_status === 2) {
						submitted++;
					} else if (q.solve_status === 1) {
						saved++;
					} else if (q.solve_status === 0) {
						attended++;
					}
				});
				const total = questionDatas.length;
				const not_attended = total - (submitted + saved + attended);
				const statsObj = { total, submitted, saved, not_attended, attended };

				const firstQuestionId = questionDatas[0]?.id;

				if (!firstQuestionId) {
					eduViewProvider.postMessage({ state: 'error', message: 'Invalid Question ID.' });
					return;
				}

				// Fetch first question


				const qData = await fetchQuestionById(firstQuestionId, test_type, moduleId ?? 0, token);
				console.log('[Amypo] qData:', qData);
				console.log('[Amypo] questionDatas:', questionDatas);

				if (qData?.l_id) {
					console.log('[Amypo Extension State] UPDATING STORAGE:', { langId: qData.l_id, hasToken: !!activeToken });
					// ✅ Save lang_id to globalState
					await context.globalState.update('amypo.langId', qData.l_id);
					await context.globalState.update('amypo.token', activeToken);
				} else {
					console.warn('[Amypo Extension State] ❌ No l_id found in qData!', qData);
				}

				const repo_name = `${user_details?.id}_${allocation_id}_${test_type}_${firstQuestionId}`;
				const repo_url = `${GIT_URL}${repo_name}`;

				let primaryLanguageId: number | undefined;
				try {
					const matchedLang = allLangDetails.find(l => l.id === qData?.l_id);
					primaryLanguageId = matchedLang?.language_id;
					console.log('qData?.l_id', qData?.l_id, allLangDetails);

					console.log('[Amypo] Matched primary language ID:', primaryLanguageId);
				} catch { /* non-critical */ }

				// ✅ CRITICAL FIX: Save cachedQuestion and post state BEFORE cloneAndOpenRepo,
				// so when openFolderWithoutReload switches the workspace (restarting the extension host),
				// the newly activated extension host IMMEDIATELY has the question data and renders without hanging on "Loading Amypo..."!
				if (qData) {
					const currentTimer = Math.max(0, Math.floor((Date.now() - testStartTime) / 1000));
					const msg = { state: 'loaded', payload: qData, stats: statsObj, aiFeatures: aiDebugerOptimizer, timer: currentTimer };
					await context.globalState.update('amypo.cachedQuestion', msg);
					eduViewProvider.postMessage(msg);
				} else {
					eduViewProvider.postMessage({ state: 'error', message: 'Failed to retrieve question details.' });
				}

				try {
					await cloneAndOpenRepo(repo_url, moduleId, primaryLanguageId);
				} finally {
					// On success the extension host usually restarts and the panel reloads without the popup.
					// Hide it here for early returns, failures, or if the host was not restarted.
					setInitLoader(false);
				}
			});

			vscode.commands.executeCommand(`${EduViewProvider.viewType}.focus`);

		} catch (error: any) {
			console.error('[Amypo EduTech] getTestDetails error:', error);

			const status = error?.response?.status;
			let msg = error?.response?.data?.message || error?.message || 'Failed to fetch test details.';
			if (status === 401) {
				msg = `Unauthorised: Invalid or expired token (401). Please verify your account/token is valid for the ${server_type} server.`;
			} else if (status === 404) {
				msg = `Test not found (404) on ${server_type} server. Please verify allocation_id ${allocation_id} exists on the ${server_type} database.`;
			} else if (status === 500) {
				msg = `Server error (500) on ${server_type} server. Please try again later.`;
			}

			eduViewProvider.updateView({
				course_name: 'Error',
				module_name: 'Access Denied',
				errorMessage: msg,
			}, () => { });
		}
	};



	// Webview Provider Setup
	const eduViewProvider = new EduViewProvider(context.extensionUri);
	// Amypo Security Log output channel removed. Logging to console instead.

	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider(
			EduViewProvider.viewType,
			eduViewProvider,
			{ webviewOptions: { retainContextWhenHidden: true } }
		)
	);



	// Helper to ignore library/build folders based on project type
	const isIgnoredFile = (filePath: string): boolean => {
		const normPath = filePath.replace(/\\/g, '/').toLowerCase();

		if (normPath.includes('/.git/') || normPath.endsWith('/.git') || normPath.startsWith('.git/')) {
			return true;
		}

		let ignoredFolders: string[] = [];
		if (currentProjectType === 'react') {
			ignoredFolders = ['node_modules', 'build', 'dist', '.next', '.cache'];
		} else if (currentProjectType === 'spring') {
			ignoredFolders = ['target', '.m2', 'bin', 'out', '.gradle'];
		} else if (currentProjectType === 'reactspring') {
			ignoredFolders = ['node_modules', 'build', 'dist', '.next', '.cache', 'target', '.m2', 'bin', 'out', '.gradle'];
		} else if (currentProjectType === 'selenium') {
			ignoredFolders = ['target', '.m2', 'bin', 'out', '.gradle', 'drivers', 'test-output', 'screenshots'];
		}

		for (const folder of ignoredFolders) {
			if (normPath.includes(`/${folder}/`) || normPath.endsWith(`/${folder}`) || normPath.startsWith(`${folder}/`)) {
				return true;
			}
		}

		return false;
	};

	const startAssessmentLockdown = async (projectPath: string): Promise<void> => {
		console.log('[Amypo Security] Assessment lockdown started.');
		await enforceAssessmentSecuritySettings(projectPath);
		startFolderAccessMonitor(projectPath);
		console.log('[Amypo Security] All lockdown layers active.');
	};

	const stopAssessmentLockdown = async (): Promise<void> => {
		console.log('[Amypo Security] Lockdown released.');
	};

	// Blocked VS Code Commands
	const BLOCKED_COMMANDS = [
		'workbench.action.files.revealActiveFileInWindows',
		'explorer.openToSide',
		'_java.upgradeWithCopilot',
		'workbench.view.extension.azureJavaMigrationExplorer',
		'workbench.extensions.action.installVSIX',
		'workbench.extensions.command.installFromVSIX',
	];

	// Commands owned by other extensions (e.g. '_java.upgradeWithCopilot' from the Java
	// extensions, which activate first on Java/Python projects) are already registered.
	// registerCommand then throws "command already exists" — that must never abort activation,
	// or the session restore below never runs and the panel stays on "Loading Amypo...".
	BLOCKED_COMMANDS.forEach(cmd => {
		try {
			context.subscriptions.push(
				vscode.commands.registerCommand(cmd, () => {
					vscode.window.showWarningMessage(
						'⚠️ This action is not allowed during assessment.',
						{ modal: false }
					);
				})
			);
		} catch (err: any) {
			console.warn(`[Amypo Security] Could not block command ${cmd}: ${err?.message ?? err}`);
		}
	});

	const CodeLogAnalysis = async (workingDir: string): Promise<string | null> => {
		try {
			const now = new Date();
			const dateStr = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

			const { stdout: stat } = await execAsync('git diff --shortstat', { cwd: workingDir });
			const { stdout: numstat } = await execAsync('git diff --numstat', { cwd: workingDir });
			const { stdout: untracked } = await execAsync('git ls-files --others --exclude-standard', { cwd: workingDir });

			const insMatch = stat.match(/(\d+) insertion/);
			const delMatch = stat.match(/(\d+) deletion/);
			const insTotal = parseInt(insMatch ? insMatch[1] : '0', 10);
			const delTotal = parseInt(delMatch ? delMatch[1] : '0', 10);
			const untrackedFiles = untracked.trim().split('\n').filter(f => f && !isIgnoredFile(f));

			let isSuspicious = false;
			let reason = '';

			if (untrackedFiles.length >= 2) {
				isSuspicious = true;
				reason = '[BULK_IMPORT]';
			}

			const fileDetails = numstat.trim().split('\n').filter(f => {
				if (!f) return false;
				const parts = f.split(/\s+/);
				const file = parts[2];
				return file ? !isIgnoredFile(file) : true;
			}).map(line => {
				const parts = line.split(/\s+/);
				const [ins, del, file] = parts;
				const insCount = parseInt(ins, 10) || 0;
				const delCount = parseInt(del, 10) || 0;

				if (insCount > 20 && (insCount > delCount * 2)) {
					isSuspicious = true;
					reason = '[FULL_REPLACE]';
				}

				return `| ${path.basename(file)} +${ins}-${del}`;
			}).join(' ');

			if (insTotal > 500) {
				isSuspicious = true;
				reason = '[MASSIVE_CHANGE]';
			}

			if (insTotal === 0 && delTotal === 0 && untrackedFiles.length === 0) {
				return null;
			}

			const flag = isSuspicious ? `🚨 ${reason} ` : '';
			const fullAnalysis = `${flag}${dateStr} [+${insTotal}-${delTotal}] ${fileDetails}`;

			if (isSuspicious) {
				console.log('[Amypo Security Log]', fullAnalysis);
				return fullAnalysis;
			}

			return null;
		} catch (err) {
			return null;
		}
	};

	let isSyncing = false;
	// Identifies the last commit that was pushed successfully in this session
	let lastPushedCommit: string | null = null;

	const getCommitKey = async (workingDir: string): Promise<string> => {
		const { stdout } = await execAsync('git rev-parse main', { cwd: workingDir });
		return `${workingDir}|${currentRepoUrl}|${stdout.trim()}`;
	};

	// True only when there is nothing to commit and main is known to be pushed
	const isAlreadySaved = async (workingDir: string): Promise<boolean> => {
		if (!lastPushedCommit) { return false; }
		try {
			const { stdout } = await execAsync('git status --porcelain', { cwd: workingDir });
			return stdout.trim() === '' && await getCommitKey(workingDir) === lastPushedCommit;
		} catch {
			return false;
		}
	};

	// Git Sync (save / pull)
	const syncGit = async (action: 'save' | 'pull', isAutoSave = false): Promise<void> => {
		if (isSyncing) {
			return;
		}
		isSyncing = true;

		try {
			if (!currentProjectPath) {
				vscode.window.showErrorMessage('Amypo: No active project found to sync.');
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'No active project found.' });
				return;
			}

			let subpath = '';
			if (currentProjectType === 'react') {
				subpath = 'reactapp';
			} else if (currentProjectType === 'reactspring') {
				subpath = '';
			} else {
				subpath = 'demo';
			}

			const fullPath = path.join(currentProjectPath, subpath);
			const workingDir = fs.existsSync(path.join(fullPath, '.git')) ? fullPath : currentProjectPath;

			if (!currentRepoUrl) {
				try {
					const { stdout } = await execAsync('git config --get remote.origin.url', { cwd: workingDir });
					if (stdout && stdout.trim()) {
						currentRepoUrl = stdout.trim();
						console.log('[Amypo Git] Recovered repoUrl from git origin:', currentRepoUrl);
					}
				} catch { }
			}

			if (!currentRepoUrl) {
				vscode.window.showErrorMessage('Amypo: Remote repository URL not found.');
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'Remote repository URL not found.' });
				return;
			}

			// Nothing changed since the last push: skip git, but keep the server state (timer) in sync
			if (isAutoSave && await isAlreadySaved(workingDir)) {
				console.log('[Amypo Git] Auto-save: no changes, skipping push.');
				await saveAmypoState('manual');
				return;
			}

			console.log(`[Amypo Git] ${action} in ${workingDir}`);
			vscode.window.setStatusBarMessage(`$(sync~spin) Amypo: ${action === 'save' ? 'Saving' : 'Pulling'} changes…`, 10000);
			eduViewProvider.postMessage({
				state: 'status',
				type: 'info',
				text: action === 'save' ? 'Saving changes…' : 'Pulling changes…',
			});

			if (action === 'save') {
				const analysis = await CodeLogAnalysis(workingDir);
				if (analysis) {
					console.log(`[Amypo Sync] Analysis: ${analysis}`);
					// throw new Error('Integrity check failed. Save aborted due to abnormal modifications.');
				}
			}

			const authenticatedUrl = injectToken(currentRepoUrl, GITHUB_TOKEN);

			if (action === 'save') {
				// Ensure Git user identity is set (critical for container/production environments)
				try {
					const courseInfo = context.globalState.get<any>('amypo.courseInfo');
					const userName = courseInfo?.user_name || 'Amypo Student';
					const userEmail = (courseInfo?.user_email && courseInfo.user_email !== 'N/A') ? courseInfo.user_email : 'student@amypo.ai';

					await execAsync(`git config user.email "${userEmail}"`, { cwd: workingDir });
					await execAsync(`git config user.name "${userName}"`, { cwd: workingDir });
				} catch (confErr) {
					console.warn('[Amypo Git] Failed to set Git user identity:', confErr);
				}

				await execAsync('git add .', { cwd: workingDir });

				try {
					await execAsync('git commit -m "User commit"', { cwd: workingDir });
				} catch (commitErr: any) {
					const commitMsg = commitErr.stderr ?? commitErr.message ?? '';
					if (commitMsg.includes('nothing to commit')) {
						console.log('[Amypo Git] Nothing new to commit.');
					} else {
						console.warn('[Amypo Git] Commit failed:', commitMsg);
					}
				}

				try {
					console.log(`[Amypo Git] Pushing to: ${authenticatedUrl.replace(GITHUB_TOKEN, '***')}`);
					lastPushedCommit = null;
					const commitKey = await getCommitKey(workingDir).catch(() => null);
					await execAsync(`git push "${authenticatedUrl}" main`, { cwd: workingDir });
					lastPushedCommit = commitKey;
				} catch (error: any) {
					console.error('[Amypo Git] Error during push:', redactToken(error?.stack ?? error));
					const errMsg = redactToken(error.stderr ?? error.message ?? 'Git push failed');
					eduViewProvider.postMessage({
						state: 'status',
						type: 'error',
						text: `Failed to push: ${errMsg.length > 100 ? errMsg.substring(0, 100) + '...' : errMsg}`
					});
					return;
				}

				const timestamp = Date.now();
				vscode.window.showInformationMessage('Changes pushed to Git successfully!');
				vscode.window.setStatusBarMessage('$(check) Amypo: Saved to cloud.', 5000);
				eduViewProvider.postMessage({ state: 'status', type: 'success', text: 'Saved to cloud successfully!' });
				eduViewProvider.postMessage({ state: 'saved', timestamp });
				console.log('[Amypo] Save Successful');

				// Sync meta-state to Amypo server
				try {
					await saveAmypoState('manual');
				} catch (error: any) {
					console.error('[Amypo Git] Error during saveAmypoState:', error);
					const errMsg = error.stderr ?? error.message ?? 'Failed to save meta-state to Amypo server';
					eduViewProvider.postMessage({ state: 'status', type: 'error', text: `Failed: ${errMsg}` });
				}

			} else {
				try {
					console.log(`[Amypo Git] Pulling from: ${authenticatedUrl.replace(GITHUB_TOKEN, '***')}`);
					await execAsync(`git pull "${authenticatedUrl}" main`, { cwd: workingDir });
					vscode.window.showInformationMessage('Amypo: Pulled latest changes successfully!');
					vscode.window.setStatusBarMessage('$(check) Amypo: Pulled latest changes.', 5000);
					eduViewProvider.postMessage({ state: 'status', type: 'success', text: 'Pull Successful: Pulled latest changes!' });
					console.log('[Amypo] Pull Successfully');
				} catch (pullErr: any) {
					console.error('[Amypo Git] Error during pull:', redactToken(pullErr?.stack ?? pullErr));
					const errMsg = redactToken(pullErr.stderr ?? pullErr.message ?? 'Git pull failed');
					vscode.window.showErrorMessage(`Amypo: Failed to pull: ${errMsg}`);
					eduViewProvider.postMessage({
						state: 'status',
						type: 'error',
						text: `Failed to pull: ${errMsg.length > 100 ? errMsg.substring(0, 100) + '...' : errMsg}`
					});
				}
			}

		} catch (error: any) {
			console.error(`[Amypo Git] Error during ${action}:`, error);
			const errMsg = error.stderr ?? error.message ?? 'Git operation failed';
			eduViewProvider.postMessage({ state: 'status', type: 'error', text: `Failed: ${errMsg}` });
		} finally {
			isSyncing = false;
		}
	};

	eduViewProvider.setOnSave(() => syncGit('save'));
	eduViewProvider.setOnPull(() => syncGit('pull'));
	eduViewProvider.setOnReload(async () => {
		try {
			const cached = context.globalState.get<any>('amypo.cachedQuestion');
			if (cached) {
				const currentTimer = Math.max(0, Math.floor((Date.now() - testStartTime) / 1000));
				eduViewProvider.postMessage({ ...cached, timer: currentTimer });
				eduViewProvider.postMessage({ state: 'status', type: 'info', text: 'Refreshed question details' });
			}
		} catch (e: any) {
			console.error('[Amypo] Reload error:', e);
		}
	});

	eduViewProvider.setOnVerify(async () => {
		console.log('[Amypo] Clicked Check Verify');
		try {

			const cachedQuestion = context.globalState.get<any>('amypo.cachedQuestion');
			if ((!currentAllocationData && !activeAllocation) || !currentProjectType) {
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'No active test found for verification.' });
				return;
			}

			const question = activeQuestionDatas[0];
			if (!question) {
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'Current question data not found.' });
				return;
			}

			eduViewProvider.postMessage({ state: 'status', type: 'info', text: 'Verification started…' });

			// Use the primary language name to determine verification logic if needed,
			// or just use the currentProjectType.

			if (!currentProjectPath) {
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'Project path not found. Please start the test first.' });
				return;
			}

			console.log('question data', question);
			console.log('cachedQuestion', cachedQuestion);


			// Extract total testcases from metadata
			let total_testcases = 0;
			const fullQuestion = cachedQuestion?.payload ?? question;
			if (fullQuestion?.testcaseCount) {

				console.log('testcaseCount', fullQuestion.testcaseCount);

				try {
					const test_count = typeof fullQuestion.testcaseCount === 'string'
						? JSON.parse(fullQuestion.testcaseCount)
						: fullQuestion.testcaseCount;

					if (currentProjectType === 'react') {
						total_testcases = parseInt(test_count?.react, 10) || 0;
					} else if (currentProjectType === 'spring') {
						total_testcases = parseInt(test_count?.spring, 10) || 0;
					} else if (currentProjectType === 'selenium') {
						total_testcases = parseInt(test_count?.selenium, 10) || 0;
					} else if (currentProjectType === 'reactspring') {
						total_testcases = (parseInt(test_count?.backend, 10) || 0) + (parseInt(test_count?.frontend, 10) || 0);
					}
				} catch (e) { }
			}

			const request = {
				project_path: currentProjectPath,
				question_id: fullQuestion?.question_id ?? question?.question_id ?? question?.id,
				qb_name: fullQuestion?.qb_name ?? question?.qb_name ?? 'practice',
				token: activeToken,
				backend_url: API_URL,
				testcase_count: total_testcases
			};

			console.log('[Amypo] Verification request:', request);

			let result;
			if (currentProjectType === 'spring') {
				result = await verifySpringBoot(request);
				console.log('springboot result', result);
			} else if (currentProjectType === 'react') {
				result = await verifyReact(request);
			} else if (currentProjectType === 'reactspring') {
				result = await verifyReactSpring(request);
				console.log('reactspring result', result);
			} else if (currentProjectType === 'selenium') {
				result = await verifySelenium(request);
				console.log('selenium result', result);
			} else {
				eduViewProvider.postMessage({ state: 'status', type: 'error', text: `Verification not implemented for ${currentProjectType}` });
				return;
			}

			if (result.success) {
				eduViewProvider.postMessage({
					state: 'status',
					type: 'success',
					text: 'All tests passed!',
					payload: result
				});
			} else {
				eduViewProvider.postMessage({
					state: 'status',
					type: 'error',
					text: 'Some tests failed. Check console for details.',
					payload: result
				});
			}

			lastVerificationResult = {
				result,
				total_testcases,
				testStartTime
			};

		} catch (error: any) {
			console.error('[Amypo] Verification error:', error);
			eduViewProvider.postMessage({ state: 'status', type: 'error', text: `Verification failed: ${error.message}` });
		}
	});

	eduViewProvider.setOnSubmit(async () => {
		console.log('[Amypo] Clicked Final Submit');
		if (!lastVerificationResult) {
			vscode.window.showWarningMessage('Amypo: Please run "Check Verify" to test your code before submitting.');
			eduViewProvider.postMessage({ state: 'status', type: 'error', text: 'Please run "Check Verify" to test your code before submitting.' });
			return;
		}

		try {
			const { result, total_testcases, testStartTime } = lastVerificationResult;
			const cachedQuestion = context.globalState.get<any>('amypo.cachedQuestion');
			const fullQuestion = cachedQuestion?.payload;
			const question = activeQuestionDatas[0];

			// Store verification mark to the backend
			const now = Date.now();
			const testTimer = Math.floor((now - testStartTime) / 1000);

			let passed_testcases = 0;

			const total_mark_raw = fullQuestion?.total_mark ?? question?.total_mark ?? 0;
			const total_mark = typeof total_mark_raw === 'string' ? parseFloat(total_mark_raw) : total_mark_raw;
			let user_mark = question?.mark ?? 0;

			if (result?.test_results) {
				passed_testcases = result.test_results?.passed ?? 0;
				result.test_results.total = total_testcases > 0 ? total_testcases : (parseInt(result.test_results.total, 10) || 0);
				result.test_results.passed = passed_testcases;
				result.test_results.failed = Math.max(0, result.test_results.total - passed_testcases);
			}

			if (total_mark > 0) {
				const countToUse = total_testcases > 0 ? total_testcases : (result?.test_results?.total > 0 ? result.test_results.total : 1);
				const each_testcase_mark = total_mark / countToUse;
				user_mark = each_testcase_mark * passed_testcases;
			}

			const payload: any = {
				allocate_id: activeAllocation?.id ? parseInt(activeAllocation.id) : (currentAllocationData?.id ? parseInt(currentAllocationData.id) : 0),
				test_type: activeTestType,
				module_id: activeModuleId,
				questionId: question?.id ?? fullQuestion?.question_id ?? 0,
				type: question?.type ?? fullQuestion?.type ?? 1,
				course_allocation_id: activeAllocation?.allocation_id ?? currentAllocationData?.allocation_id ?? 0,
				topic_id: activeAllocation?.topic_id ?? currentAllocationData?.topic_id ?? 0,
				db: activeAllocation?.db ?? currentAllocationData?.db ?? '',
				topic_test_id: activeAllocation?.topic_id ?? currentAllocationData?.topic_id ?? activeAllocation?.test_id ?? 0,
				solution: '',
				question_timer: testTimer,
				run_count: question?.run_count ?? 0,
				verify_count: (question?.verify_count ?? 0) + 1,
				deb_count: question?.deb_count ?? 0,
				opt_count: question?.opt_count ?? 0,
				compile_id: question?.compile_id ?? 0,
				error: question?.error_array ?? [],
				mark: user_mark,
				test_cases: result?.test_results ? result.test_results : [],
				timer: testTimer,
				tab_switched: 0,
				question_category: fullQuestion?.question_category ?? question?.question_category ?? 0,
				total_mark: total_mark,
				qb_name: fullQuestion?.qb_name ?? question?.qb_name ?? 0,
				q_id: fullQuestion?.question_id ?? question?.question_id ?? 0,
			};

			console.log('[Amypo] Payload for submit mark:', payload);

			const baseApi = API_URL || getApiUrl(server_type || context.globalState.get<string>('amypo.serverType'));
			const endpoint = activeTestType === 2
				? `${baseApi}/sandbox/link_submit`
				: `${baseApi}/sandbox/submit`;

			const tokenToUse = activeToken || context.globalState.get<string>('amypo.token') || '';
			const resp = await jsonsubmitData(payload, endpoint, 0, tokenToUse);
			console.log('[Amypo] Submit mark resp:', resp);

			if (resp?.status === 200 || resp?.status === 201) {
				if (question) {
					question.solve_status = 2; // update local status to submitted
				}
				vscode.window.showInformationMessage('Amypo: Final results submitted successfully!');
				eduViewProvider.postMessage({ state: 'status', type: 'success', text: 'Final results submitted successfully!' });
				console.log('[Amypo] Final Submit Successful');
			} else {
				throw new Error(resp?.message || 'Submission failed');
			}
		} catch (error: any) {
			console.error('[Amypo] Error during final submission:', error);
			eduViewProvider.postMessage({ state: 'status', type: 'error', text: `Submission failed: ${error.message}` });
		}
	});

	// Auto-start on activation with Workspace Guard
	try {
		vscode.commands.executeCommand('workbench.action.focusAuxiliaryBar');
	} catch { /* command not available */ }

	// Auto-save every 1.5 minutes
	const autoSaveInterval = setInterval(() => {
		if (currentProjectPath && currentRepoUrl) {
			console.log('[Amypo] Auto-save triggered.');
			syncGit('save', true).catch(err => {
				console.error('[Amypo] Auto-save error:', err);
			});
		}
	}, 90000);

	context.subscriptions.push({ dispose: () => clearInterval(autoSaveInterval) });
	vscode.commands.executeCommand(`${EduViewProvider.viewType}.focus`);

	// Check if test was already started (survives extension host restart)
	const testAlreadyStarted = context.globalState.get<boolean>('amypo.testStarted') === true;

	// Also check workspace folder as a fallback
	// Normalize path separators and case to prevent mismatch on Windows
	const currentFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	const amypoWorkspace = path.join(process.env.LOCALAPPDATA || os.homedir(), 'amypo', 'workspace');

	const normalizedCurrent = currentFolder?.replace(/\\/g, '/').toLowerCase() ?? '';
	const normalizedAmypo = amypoWorkspace.replace(/\\/g, '/').toLowerCase();
	const isInsideAmypoProject = normalizedCurrent.startsWith(normalizedAmypo);

	console.log('[Amypo] Guard check:', { currentFolder: normalizedCurrent, amypoWorkspace: normalizedAmypo, isInsideAmypoProject });

	// Use testStarted (flag) AND isInsideAmypoProject (location) to decide whether to restore session automatically.
	const shouldRestore = testAlreadyStarted && isInsideAmypoProject;
	console.log('restore datas:', testAlreadyStarted, isInsideAmypoProject);


	if (shouldRestore) {
		console.log('[Amypo] Re-activation detected (testStarted=' + testAlreadyStarted + ', insideProject=' + isInsideAmypoProject + '). Restoring session…');

		// Ensure the restored/reloaded window enters fullscreen / brings itself to focus
		setTimeout(() => {
			try {
				if (process.platform === 'darwin') {
					vscode.commands.executeCommand('workbench.action.enterFullScreen');
				}
			} catch { }
		}, 1000);

		// Restore saved data from globalState
		currentAllocationData = context.globalState.get('amypo.allocationData') ?? null;
		currentProjectPath = context.globalState.get<string>('amypo.projectPath') ?? null;
		currentRepoUrl = context.globalState.get<string>('amypo.repoUrl') ?? null;
		currentProjectType = context.globalState.get<'react' | 'reactspring' | 'spring' | 'selenium'>('amypo.projectType') ?? 'spring';
		activeToken = context.globalState.get<string>('amypo.token') ?? '';
		const restoredServer = normalizeServerType(context.globalState.get<string>('amypo.serverType'));
		if (restoredServer) {
			server_type = restoredServer;
			API_URL = getApiUrl(server_type);
		}

		// 🔒 Security: restart the folder access monitor now that we know the project path.
		// Not awaited: settings writes can be slow right after the workspace switch (Java
		// extensions write the same files on Spring Boot projects) and must not delay the
		// question panel. Lockdown is started below, once the ready callback is registered.
		const restoredProjectPath = currentProjectPath;

		// ✅ Restore langId and token to storage for extensions panel
		const cachedQuestion = context.globalState.get<any>('amypo.cachedQuestion');
		const langId = cachedQuestion?.payload?.l_id;
		if (langId) {
			await context.globalState.update('amypo.langId', langId);
			console.log('[Amypo] LangId restored to storage:', langId);
		}
		await context.globalState.update('amypo.testStarted', true); // Re-confirm test is active
		await context.globalState.update('amypo.token', activeToken);
		const lastTest = context.globalState.get<any>('amypo.lastTest');
		if (lastTest) {
			activeTestType = lastTest.test_type ?? 0;
			activeModuleId = lastTest.module_id ?? 0;
			console.log('[Amypo] Restored test metadata:', { activeTestType, activeModuleId });
		}

		console.log('[Amypo] Restored state:', { currentProjectPath, currentRepoUrl, currentProjectType });

		// Restore metadata for API sync
		const cachedDetails = context.globalState.get<any>('amypo.testDetails');
		const cachedQuestions = context.globalState.get<any>('amypo.questionData');

		if (cachedDetails) {
			console.log('[Amypo] Restoring metadata from cache…');
			activeAllocation = cachedDetails.allocation;
			if (!currentAllocationData || !currentAllocationData.topic_id || !currentAllocationData.db) {
				currentAllocationData = { ...currentAllocationData, ...cachedDetails.allocation };
			}
		}
		if (cachedQuestions) {
			activeQuestionDatas = cachedQuestions;
		}
		const aiFeatures = context.globalState.get<any>('amypo.aiFeatures');

		/**
		 * Shows the question panel in restore mode with `message` (question or error). Always
		 * replaces the "Loading Amypo..." placeholder, which cannot display messages itself.
		 */
		const showRestored = (message: any): void => {
			const extVersion = vscode.extensions.getExtension('AMYPO.amypo-question-latest')?.packageJSON?.version ?? '';
			const savedCourseInfo = context.globalState.get<any>('amypo.courseInfo')
				?? { course_name: 'Amypo coder', module_name: 'Assessment' };
			eduViewProvider.showWithMessage(
				{ ...savedCourseInfo, shouldRestore: true, version: extVersion, timer: message?.timer },
				message
			);
		};

		// Wait for webview to signal 'ready' before sending data
		eduViewProvider.setOnReady(async () => {
			try {
				console.log('[Amypo] Webview ready — restoring question…');

				// Git credentials are refreshed in the background; the cached question does not need them
				const gitDetailsReady = fetchGitDetails(activeToken).then(() => {
					// Folder is open now — pull the rest of the Git history (clone was --depth 1)
					unshallowRepoInBackground(currentProjectPath);
				});

				// Check if we have a cached question from a very recent transition
				const cachedMsg = context.globalState.get<any>('amypo.cachedQuestion');
				if (cachedMsg) {
					console.log('[Amypo] Using cached question data (transition recovery)', cachedMsg);

					showRestored(cachedMsg);

					const savedTestData = context.globalState.get<any>('amypo.testData');
					const elapsedSeconds = parseInt(savedTestData?.time ?? '0');
					testStartTime = Date.now() - (elapsedSeconds * 1000);
					return;
				}

				// A fresh fetch needs the Git credentials
				await gitDetailsReady;

				// Otherwise, perform fresh fetch (this handles manual vs code reloads)
				if (!lastTest) {
					console.warn('[Amypo Restore] No lastTest metadata found — cannot restore session details.');
					showRestored({ state: 'error', message: 'Session metadata missing.' });
					return;
				}

				const initResp = await checkStoreInitialData(
					lastTest.allocation_id,
					lastTest.test_type,
					activeToken,
					lastTest.module_id
				);

				if (!initResp) {
					showRestored({ state: 'error', message: 'Failed to initialise test log.' });
					return;
				}

				// Resume timer if test was already in progress
				if (initResp.test_data?.time) {
					const elapsedSeconds = parseInt(initResp.test_data.time);
					testStartTime = Date.now() - (elapsedSeconds * 1000);
					console.log(`[Amypo Restore] Resuming test timer from ${elapsedSeconds}s`);
				}

				// Cache test_data for restoration
				await context.globalState.update('amypo.testData', initResp.test_data);

				const questionDatas = initResp.question_datas ?? [];
				activeQuestionDatas = questionDatas;
				if (questionDatas.length === 0) {
					showRestored({ state: 'error', message: 'No questions allocated.' });
					return;
				}

				// Question stats
				let submitted = 0, saved = 0, attended = 0;
				questionDatas.forEach((q: any) => {
					if (q.solve_status === 2) {
						submitted++;
					} else if (q.solve_status === 1) {
						saved++;
					} else if (q.solve_status === 0) {
						attended++;
					}
				});

				const statsObj = {
					total: questionDatas.length,
					submitted,
					saved,
					attended,
					not_attended: questionDatas.length - (submitted + saved + attended)
				};

				const firstQuestionId = questionDatas[0]?.id;

				const qData = await fetchQuestionById(
					firstQuestionId,
					lastTest.test_type,
					lastTest.module_id,
					activeToken
				);

				const currentTimer = Math.max(0, Math.floor((Date.now() - testStartTime) / 1000));
				const questionMessage = qData
					? { state: 'loaded', payload: qData, stats: statsObj, aiFeatures, timer: currentTimer }
					: { state: 'error', message: 'Failed to retrieve question details.' };

				if (qData) {
					await context.globalState.update('amypo.cachedQuestion', questionMessage);
				}

				showRestored(questionMessage);

				// ✅ Refresh extensions panel after data is ready
				setTimeout(() => {
					vscode.commands.executeCommand(
						'workbench.extensions.action.refreshExtension'
					).then(undefined, () => {
						// ignore if command not found
					});
					console.log('[Amypo] Extensions panel refresh triggered');
				}, 2000);

			} catch (err) {
				console.error('[Amypo] Session restore error:', err);
				showRestored({ state: 'error', message: 'Error restoring session.' });
			}
		});

		if (restoredProjectPath) {
			startAssessmentLockdown(restoredProjectPath).catch(err => {
				console.error('[Amypo Security] Failed to start lockdown after restore:', err);
			});
		}

	} else {
		// Fresh launch — wait for deep link or show error after timeout
		freshLaunchTimer = setTimeout(() => {
			if (!activeToken) {
				console.log('[Amypo] No deep link received. Showing error view.');
				eduViewProvider.updateView({
					course_name: 'Amypo coder',
					module_name: 'Data Not Received',
					errorMessage: 'Couldn\'t fetch test details. Please close the editor and relaunch the test.'
				}, () => { });
			}
		}, 15000); // first launch after install/update can be slow to deliver the portal link


		// Clear session-specific caches on fresh start (e.g. VS Code opened without a folder)
		if (normalizedCurrent === '') {
			await context.globalState.update('amypo.cachedQuestion', undefined);
			await context.globalState.update('amypo.courseInfo', undefined);
		}

		console.log('Get test details called');

		// For development: you can uncomment the lines below to test with static details
		// server_type = 'development';
		// API_URL = getApiUrl(server_type);
		// getTestDetails(STATIC_ALLOCATION_ID, STATIC_TEST_TYPE, STATIC_TOKEN, STATIC_MODULE_ID);
	}

	// ── Safety net: never leave "Loading Amypo..." up in a window holding an Amypo project ──
	const PANEL_WATCHDOG_MS = 20000;
	setTimeout(() => {
		if (eduViewProvider.hasContent || isExiting || !isInsideAmypoProject) {
			return;
		}
		const cachedMsg = context.globalState.get<any>('amypo.cachedQuestion');
		console.warn('[Amypo] Question panel still empty after activation — forcing restore.', {
			shouldRestore,
			testStarted: testAlreadyStarted,
			hasCachedQuestion: !!cachedMsg,
		});
		const extVersion = context.extension.packageJSON?.version ?? '';
		const savedCourseInfo = context.globalState.get<any>('amypo.courseInfo')
			?? { course_name: 'Amypo coder', module_name: 'Assessment' };
		eduViewProvider.showWithMessage(
			{ ...savedCourseInfo, shouldRestore: true, version: extVersion, timer: cachedMsg?.timer },
			cachedMsg ?? { state: 'error', message: 'Could not restore your test. Please close the editor and relaunch the test from the portal.' }
		);
	}, PANEL_WATCHDOG_MS);

	// ── Everything is set up — process deep links from now on ──
	deepLinkProcessor = processDeepLink;
	const linksToProcess = queuedLinks.splice(0);
	if (linksToProcess.length === 0 && !shouldRestore) {
		// A link saved by a window that reloaded before handling it (e.g. extension self-update)
		const saved = context.globalState.get<{ uri: string; time: number }>(PENDING_LINK_KEY);
		if (saved && Date.now() - saved.time < PENDING_LINK_MAX_AGE_MS) {
			console.log('[Amypo] Replaying deep link saved before the window reloaded.');
			linksToProcess.push(vscode.Uri.parse(saved.uri));
		}
	}
	if (linksToProcess.length === 0) {
		await context.globalState.update(PENDING_LINK_KEY, undefined);
	}
	for (const uri of linksToProcess) {
		processDeepLink(uri).catch(err => console.error('[Amypo] Deep link handling failed:', err));
	}

	async function doExitAndSave() {
		if (isExiting) {
			return;
		}
		isExiting = true;

		stopFolderAccessMonitor();

		await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: 'Amypo: Performing final save...',
			cancellable: false
		}, async (progress) => {
			try {
				const projectPathToDelete = currentProjectPath;

				if (activeQuestionDatas && activeQuestionDatas.length > 0) {
					progress.report({ message: 'Syncing Git and Server state...' });
					// syncGit('save') handles both Git push and Amypo state sync
					await syncGit('save');
				}

				// Delete the local project folder after saving
				if (projectPathToDelete && fs.existsSync(projectPathToDelete)) {
					progress.report({ message: 'Deleting local project folder...' });

					// Close all editors to release file locks
					await vscode.commands.executeCommand('workbench.action.closeAllEditors');



					try {
						await fs.promises.rm(projectPathToDelete, { recursive: true, force: true });
						console.log(`[Amypo] Deleted project folder: ${projectPathToDelete}`);
					} catch (err) {
						console.warn(`[Amypo] Folder is locked, deferring deletion to background process...`);

						if (process.platform === 'win32') {
							const scriptPath = path.join(os.tmpdir(), `amypo-cleanup-${Date.now()}.ps1`);
							// Use \\?\ prefix to bypass shell restrictions on CLSID folders
							const psScript = `
								$folder = '\\\\?\\${projectPathToDelete.split('/').join('\\\\')}'
								$maxRetries = 15
								$retryCount = 0
								Start-Sleep -Seconds 3
								while (Test-Path -LiteralPath $folder) {
									if ($retryCount -ge $maxRetries) { break }
									try {
										Remove-Item -LiteralPath $folder -Recurse -Force -ErrorAction Stop
										break
									} catch {
										$retryCount++
										Start-Sleep -Seconds 2
									}
								}
								Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue
							`;
							fs.writeFileSync(scriptPath, psScript);

							const child = require('child_process').spawn('cmd.exe', [
								'/c', 'start', '""', '/MIN', 'powershell.exe',
								'-WindowStyle', 'Hidden',
								'-NoProfile',
								'-ExecutionPolicy', 'Bypass',
								'-File', scriptPath
							], {
								detached: true,
								stdio: 'ignore',
								windowsHide: true
							});
							child.unref();
						}
					}
				}

				progress.report({ message: 'Cleaning session state...' });
				await stopAssessmentLockdown();
				callMurugaExit();

				// Restore original dimensions setting on macOS
				if (process.platform === 'darwin') {
					try {
						const originalDimensions = context.globalState.get('amypo.originalDimensions');
						await vscode.workspace.getConfiguration('window').update('newWindowDimensions', originalDimensions, vscode.ConfigurationTarget.Global);
					} catch { }
				}

				// Clear persistent state
				await context.globalState.update('amypo.testStarted', false);
				await context.globalState.update('amypo.langId', undefined);
				await context.globalState.update('amypo.token', undefined);
				await context.globalState.update('amypo.allocationData', undefined);
				await context.globalState.update('amypo.testDetails', undefined);
				await context.globalState.update('amypo.testData', undefined);
				await context.globalState.update('amypo.questionData', undefined);
				await context.globalState.update('amypo.courseInfo', undefined);
				await context.globalState.update('amypo.cachedQuestion', undefined);
				await context.globalState.update('amypo.serverType', undefined);

				// Virtual drive unmapping removed as it's no longer used
				// await unmapVirtualDrive();

				// Final exit — use quit on macOS to fully terminate the app
				// (closeWindow only closes the window but leaves the app in the dock)
				if (process.platform === 'darwin') {
					// Suppress the built-in quit confirmation since we already confirmed above
					try {
						await vscode.workspace.getConfiguration('window').update('confirmBeforeClose', 'never', vscode.ConfigurationTarget.Global);
					} catch { }
					vscode.commands.executeCommand('workbench.action.quit');
				} else {
					vscode.commands.executeCommand('workbench.action.closeWindow');
				}
			} catch (error) {
				vscode.window.showErrorMessage('Failed to save progress on exit. Please try manual save first.');
			}
		});
	};

	// Global interceptor to handle 401 Backend Errors with a Modal Alert
	axios.interceptors.response.use(
		response => response,
		async error => {
			if (error.response?.status === 401) {
				const isQuestionLoaded = activeQuestionDatas && activeQuestionDatas.length > 0;
				const exitTitle = isQuestionLoaded ? 'Save & Exit' : 'Exit';
				const saveExitItem: vscode.MessageItem = { title: exitTitle, isCloseAffordance: true };
				const choice = await vscode.window.showWarningMessage(
					isQuestionLoaded
						? 'Session Expired (401)! Please save your progress and exit to sync to the cloud.'
						: 'Session Expired (401)! Please exit.',
					{ modal: true },
					saveExitItem
				);

				if (choice === saveExitItem) {
					doExitAndSave();
				}
			}
			return Promise.reject(error);
		}
	);
	// ✅ Add version command
	context.subscriptions.push(
		vscode.commands.registerCommand(
			'amypo.checkVersion', () => {
				const version = vscode.extensions
					.getExtension('AMYPO.amypo-question-latest')
					?.packageJSON?.version;
				vscode.window.showInformationMessage(
					`Amypo Version: ${version}`
				);
			})
	);

	// ✅ Intercept restricted shortcuts (e.g. Ctrl+Shift+X for extensions viewlet)
	context.subscriptions.push(
		vscode.commands.registerCommand('amypo.blockAction', () => {
			vscode.window.showWarningMessage('⚠️ This action is not allowed during the assessment.');
		})
	);

	context.subscriptions.push(vscode.commands.registerCommand('amypo.exit', async () => {
		const isQuestionLoaded = activeQuestionDatas && activeQuestionDatas.length > 0;
		const exitButton = isQuestionLoaded ? 'Save & Exit' : 'Exit';
		const message = isQuestionLoaded
			? 'Are you sure you want to finish and exit? Your current progress will be synced to the cloud.'
			: 'Are you sure you want to exit?';

		const choice = await vscode.window.showWarningMessage(
			message,
			{ modal: true },
			exitButton
		);

		if (choice !== exitButton) {
			return;
		}

		doExitAndSave();
	}));
}

export function deactivate() { }
