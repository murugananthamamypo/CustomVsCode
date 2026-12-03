/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const LINE_PREFIX = 'AMYPO:';
const CHECK_INTERVAL_SECONDS = 10;
const RESTART_DELAY_MS = 2000;
const WATCHDOG_INTERVAL_MS = 15000;
const HEARTBEAT_TIMEOUT_MS = 60000;

export interface WindowsMonitorOptions {
	/** Script to run. It is written to a fresh temp file each time the helper starts. */
	readonly script: string;
	readonly args: readonly string[];
	onViolations(violations: string[]): void;
}

/**
 * Keeps a single PowerShell process alive that performs the checks in a loop,
 * instead of starting a new PowerShell for every check. The helper prints one line
 * per check, which doubles as a heartbeat. It is restarted if it exits or goes silent.
 */
export class WindowsMonitor {

	private child: ChildProcess | null = null;
	private scriptPath: string | null = null;
	private restartTimer: NodeJS.Timeout | null = null;
	private watchdog: NodeJS.Timeout | null = null;
	private lastHeartbeat = 0;
	private stopped = false;

	constructor(private readonly options: WindowsMonitorOptions) { }

	start(): void {
		this.launch();
		this.watchdog = setInterval(() => {
			if (this.child && Date.now() - this.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
				console.warn('[Amypo Security] Monitor helper is not responding, restarting it.');
				this.child.kill();
			}
		}, WATCHDOG_INTERVAL_MS);
	}

	stop(): void {
		this.stopped = true;
		if (this.watchdog) { clearInterval(this.watchdog); this.watchdog = null; }
		if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
		const child = this.child;
		this.child = null;
		child?.kill();
		this.deleteScript();
	}

	private launch(): void {
		if (this.stopped) { return; }

		this.deleteScript();
		this.lastHeartbeat = Date.now();

		let child: ChildProcess;
		try {
			this.scriptPath = path.join(os.tmpdir(), `amypo-monitor-${process.pid}-${Date.now()}.ps1`);
			// BOM so that Windows PowerShell 5.1 reads the file as UTF-8
			fs.writeFileSync(this.scriptPath, String.fromCharCode(0xFEFF) + this.options.script, 'utf8');
			child = spawn('powershell', [
				'-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
				'-File', this.scriptPath,
				...this.options.args
			], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
		} catch (err) {
			console.warn('[Amypo Security] Could not start monitor helper:', err);
			this.scheduleRestart();
			return;
		}
		this.child = child;

		let buffer = '';
		child.stdout?.setEncoding('utf8');
		child.stdout?.on('data', (chunk: string) => {
			if (this.child !== child) { return; }
			buffer += chunk;
			const lines = buffer.split(/\r?\n/);
			buffer = lines.pop() ?? '';
			for (const line of lines) {
				this.handleLine(line);
			}
		});
		child.stderr?.setEncoding('utf8');
		child.stderr?.on('data', (chunk: string) => {
			console.warn('[Amypo Security] Monitor stderr:', chunk.substring(0, 200));
		});

		const onEnded = (reason: unknown) => {
			if (this.child !== child) { return; } // stopped, replaced or already handled
			this.child = null;
			console.warn('[Amypo Security] Monitor helper ended, restarting:', reason);
			this.scheduleRestart();
		};
		child.once('error', onEnded);
		child.once('exit', code => onEnded(`exit code ${code}`));
	}

	private handleLine(line: string): void {
		if (!line.startsWith(LINE_PREFIX)) { return; }
		try {
			const parsed = JSON.parse(line.substring(LINE_PREFIX.length));
			if (!Array.isArray(parsed)) { return; }
			this.lastHeartbeat = Date.now();
			this.deleteScript(); // loaded by now, so do not leave it behind after a crash
			if (parsed.length > 0) {
				this.options.onViolations(parsed.map(String));
			}
		} catch {
			// incomplete or unexpected output, the watchdog covers a broken helper
		}
	}

	private scheduleRestart(): void {
		if (this.stopped || this.restartTimer) { return; }
		this.restartTimer = setTimeout(() => {
			this.restartTimer = null;
			this.launch();
		}, RESTART_DELAY_MS);
	}

	private deleteScript(): void {
		if (!this.scriptPath) { return; }
		try { fs.unlinkSync(this.scriptPath); } catch { /* ignore */ }
		this.scriptPath = null;
	}
}

export function createMonitorScript(): string {
	return [
		'param([string]$ProjectPath, [string]$AppRoot, [int]$SelfPid, [int]$ParentPid)',
		'',
		'# ONLY these editor process names are blocked',
		'$blockedEditors = @(',
		'  "code", "cursor", "sublime_text", "atom", "brackets", "bluefish", "emacs",',
		'  "idea64", "webstorm64", "pycharm64", "rider64", "eclipse", "devenv",',
		'  "winscp", "filezilla", "totalcmd", "spyder",',
		'  "cody", "codex", "windsurf", "Devin", "tabnine", "codeium", "interpreter", "mentat", "swe-agent", "antigravity", "antigravity ide", "antigravity-ide"',
		')',
		'',
		'# Normalize project path',
		'$pp = $ProjectPath.ToLower().Replace("/", "\\")',
		'$pp_alt = $ProjectPath.ToLower().Replace("\\", "/")',
		'$ar = $AppRoot.ToLower()',
		'',
		'# PIDs to ignore (our own AmypoCoder process tree)',
		'$ignorePids = [System.Collections.Generic.HashSet[int]]::new()',
		'$ignorePids.Add($SelfPid) | Out-Null',
		'$ignorePids.Add($ParentPid) | Out-Null',
		'',
		'while ($true) {',
		'  # Stop when the extension host is gone (also covers a crash)',
		'  if (-not (Get-Process -Id $SelfPid -ErrorAction SilentlyContinue)) {',
		'    exit 0',
		'  }',
		'',
		'  # Safely close any File Explorer windows viewing the project folder or amypo workspace',
		'  try {',
		'    $shell = New-Object -ComObject Shell.Application',
		'    foreach ($win in $shell.Windows()) {',
		'      try {',
		'        $loc = $win.LocationURL',
		'        if ($loc) {',
		'          $decoded = [Uri]::UnescapeDataString($loc).ToLower()',
		'          if ($decoded -like "*$pp*" -or $decoded -like "*$pp_alt*" -or $decoded -like "*amypo*workspace*") {',
		'            $win.Quit()',
		'          }',
		'        }',
		'      } catch {}',
		'    }',
		'  } catch {}',
		'',
		'  $violations = [System.Collections.Generic.List[string]]::new()',
		'',
		'  # Scan all running processes',
		'  foreach ($proc in (Get-Process -ErrorAction SilentlyContinue)) {',
		'    try {',
		'      # Skip our own process tree',
		'      if ($ignorePids.Contains($proc.Id)) { continue }',
		'',
		'      $pName = $proc.Name.ToLower() -replace "\\.exe$", ""',
		'',
		'      # Only check blocked editors, skip everything else',
		'      if ($blockedEditors -notcontains $pName) { continue }',
		'',
		'      # Skip our own AmypoCoder instance explicitly',
		'      if ($pName -like "*amypocoder*") { continue }',
		'',
		'      $cmd = ""',
		'      try {',
		'        $wmiProc = Get-WmiObject Win32_Process -Filter "ProcessId=$($proc.Id)" -ErrorAction SilentlyContinue',
		'        $cmd = $wmiProc.CommandLine.ToLower()',
		'      } catch {}',
		'',
		'      if ($cmd -like "*$ar*") { continue }',
		'',
		'      # This is an unauthorized editor, report it',
		'      $violations.Add("$($proc.Name)|$($proc.Id)|Unauthorized editor running")',
		'',
		'    } catch {}',
		'  }',
		'',
		'  # One line per check, which also serves as a heartbeat',
		`  [Console]::Out.WriteLine("${LINE_PREFIX}" + (ConvertTo-Json -InputObject @($violations.ToArray()) -Compress))`,
		'  [Console]::Out.Flush()',
		`  Start-Sleep -Seconds ${CHECK_INTERVAL_SECONDS}`,
		'}',
	].join('\r\n');
}
