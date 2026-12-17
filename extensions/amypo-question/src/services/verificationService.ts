/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { exec } from 'child_process';
import axios from 'axios';
import * as vscode from 'vscode';
import { getFreshWindowsEnv } from './envService';
import extract = require('extract-zip');

async function hideTestFolder(projectPath: string, folderPattern: string, gitPattern: string) {
	try {
		const config = vscode.workspace.getConfiguration('files');
		const excludes: any = { ...(config.get('exclude') || {}) };
		if (!excludes[folderPattern]) {
			excludes[folderPattern] = true;
			await config.update('exclude', excludes, vscode.ConfigurationTarget.Workspace);
		}

		// Also add to .git/info/exclude to hide from Git
		const gitExcludePath = path.join(projectPath, '.git', 'info', 'exclude');
		if (fs.existsSync(path.dirname(gitExcludePath))) {
			let content = '';
			if (fs.existsSync(gitExcludePath)) {
				content = fs.readFileSync(gitExcludePath, 'utf8');
			}
			const gitPatternFormatted = gitPattern.replace(/\\/g, '/');
			if (!content.includes(gitPatternFormatted)) {
				fs.appendFileSync(gitExcludePath, `\n${gitPatternFormatted}\n`);
			}
		}
	} catch (e) {
		console.warn('Could not hide test folder', e);
	}
}

async function unhideTestFolder(projectPath: string, folderPattern: string, gitPattern: string) {
	try {
		const config = vscode.workspace.getConfiguration('files');
		const excludes: any = { ...(config.get('exclude') || {}) };
		if (excludes[folderPattern]) {
			delete excludes[folderPattern];
			await config.update('exclude', excludes, vscode.ConfigurationTarget.Workspace);
		}

		// Remove from .git/info/exclude
		const gitExcludePath = path.join(projectPath, '.git', 'info', 'exclude');
		if (fs.existsSync(gitExcludePath)) {
			let content = fs.readFileSync(gitExcludePath, 'utf8');
			const gitPatternFormatted = gitPattern.replace(/\\/g, '/');
			if (content.includes(gitPatternFormatted)) {
				const lines = content.split('\n').filter(line => line.trim() !== gitPatternFormatted);
				fs.writeFileSync(gitExcludePath, lines.join('\n'));
			}
		}
	} catch (e) {
		console.warn('Could not unhide test folder', e);
	}
}

export interface VerificationRequest {
	project_path: string;
	question_id: number;
	qb_name: string;
	token: string;
	backend_url: string;
	testcase_count?: number;
}

/**
 * Executes a command and captures output even if it fails
 */
export function execAllowFail(command: string, options: any = {}): Promise<{ stdout: string, stderr: string, exitCode: number }> {
	return new Promise(resolve => {
		const env = options.env || getFreshWindowsEnv();
		exec(command, { ...options, env }, (error, stdout, stderr) => {
			resolve({
				stdout: stdout ? stdout.toString() : '',
				stderr: stderr ? stderr.toString() : '',
				exitCode: error ? (error as any).code || 1 : 0,
			});
		});
	});
}

export function parseTestResults(output: string) {
	const results: any = {
		total: 0,
		passed: 0,
		failed: 0,
		skipped: 0,
		errors: 0,
		passedTests: [] as string[],
		failedTests: [] as string[],
		skippedTests: [] as string[],
		errorTests: [] as string[]
	};

	// Parse Maven Surefire summary
	const testRegex = /Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)/;
	const match = output.match(testRegex);

	if (match) {
		results.total = parseInt(match[1]);
		results.failed = parseInt(match[2]);
		results.errors = parseInt(match[3]);
		results.skipped = parseInt(match[4]);
		results.passed = results.total - results.failed - results.errors - results.skipped;
	}

	// Extract individual test cases with PASS status
	const passRegex = /(\S+)\s+-\s+PASS/g;
	let passMatch;
	while ((passMatch = passRegex.exec(output)) !== null) {
		results.passedTests.push(passMatch[1]);
	}

	// Extract failed test cases (FAIL status)
	const failRegex = /(\S+)\s+-\s+FAIL/g;
	let failMatch;
	while ((failMatch = failRegex.exec(output)) !== null) {
		results.failedTests.push(failMatch[1]);
	}

	// Extract skipped test cases (SKIP status)
	const skipRegex = /(\S+)\s+-\s+SKIP/g;
	let skipMatch;
	while ((skipMatch = skipRegex.exec(output)) !== null) {
		results.skippedTests.push(skipMatch[1]);
	}

	// Extract error test cases (ERROR status)
	const errorRegex = /^(\w+):\s*ERROR$/gm;
	let errorMatch;
	while ((errorMatch = errorRegex.exec(output)) !== null) {
		results.errorTests.push(errorMatch[1]);
	}

	return results;
}

export function parseReactTestResults(output: string) {
	const results: any = {
		total: 0,
		passed: 0,
		failed: 0,
		skipped: 0,
		errors: 0,
		passedTests: [] as string[],
		failedTests: [] as string[],
		skippedTests: [] as string[],
		errorTests: [] as string[]
	};

	if (!output) return results;

	// Strip ANSI codes to simplify parsing
	const cleanOutput = output.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');

	// Parse summary counts
	const testsLineMatch = cleanOutput.match(/Tests:\s+(.+)/);
	if (testsLineMatch) {
		const statsStr = testsLineMatch[1];
		const totalMatch = statsStr.match(/(\d+)\s+total/);
		const passedMatch = statsStr.match(/(\d+)\s+passed/);
		const failedMatch = statsStr.match(/(\d+)\s+failed/);
		const skippedMatch = statsStr.match(/(\d+)\s+skipped/);

		if (totalMatch) results.total = parseInt(totalMatch[1], 10);
		if (passedMatch) results.passed = parseInt(passedMatch[1], 10);
		if (failedMatch) results.failed = parseInt(failedMatch[1], 10);
		if (skippedMatch) results.skipped = parseInt(skippedMatch[1], 10);
	}

	// Extract individual test cases
	const passRegex = /^\s*(?:✓|√)\s+(.+?)(?:\s+\(\d+\s*s?ms\))?$/gm;
	let passMatch;
	while ((passMatch = passRegex.exec(cleanOutput)) !== null) {
		results.passedTests.push(passMatch[1].trim());
	}

	const failRegex = /^\s*(?:✕|x|×)\s+(.+?)(?:\s+\(\d+\s*s?ms\))?$/gm;
	let failMatch;
	while ((failMatch = failRegex.exec(cleanOutput)) !== null) {
		results.failedTests.push(failMatch[1].trim());
	}

	const skipRegex = /^\s*(?:○|-)\s+(.+?)(?:\s+\(\d+\s*s?ms\))?$/gm;
	let skipMatch;
	while ((skipMatch = skipRegex.exec(cleanOutput)) !== null) {
		results.skippedTests.push(skipMatch[1].trim());
	}

	// Fallback if summary was not found but we parsed valid items
	if (results.total === 0 && (results.passedTests.length > 0 || results.failedTests.length > 0 || results.skippedTests.length > 0)) {
		results.passed = results.passedTests.length;
		results.failed = results.failedTests.length;
		results.skipped = results.skippedTests.length;
		results.total = results.passed + results.failed + results.skipped;
	}

	return results;
}

// Shortens a Vitest failure message for students: drops colours, the stack trace,
// Testing Library's role list / page HTML dump, and absolute project paths.
function cleanVitestError(message: string, projectRoot: string): string {
	let msg = (message || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');

	const stackAt = msg.search(/\n\s+at /);
	if (stackAt !== -1) msg = msg.slice(0, stackAt);

	for (const marker of ['\n\nHere are the accessible roles', '\n\nIgnored nodes', '\n\n<body>']) {
		const i = msg.indexOf(marker);
		if (i !== -1) msg = msg.slice(0, i);
	}

	msg = msg.split(projectRoot + path.sep).join('').split(projectRoot).join('').trim();
	return msg.length > 1000 ? msg.slice(0, 1000) + '…' : msg;
}

// Reads the Vitest JSON report (--reporter=json). Keeps titles, status and a cleaned
// error per failed test (see cleanVitestError) — never the raw failureMessages.
export function readVitestReport(reportPath: string, projectRoot: string = '') {
	const errorDetails: { title: string; message: string }[] = [];
	const results: any = {
		total: 0,
		passed: 0,
		failed: 0,
		skipped: 0,
		errors: 0,
		passedTests: [] as string[],
		failedTests: [] as string[],
		skippedTests: [] as string[],
		errorTests: [] as string[]
	};

	if (!reportPath || !fs.existsSync(reportPath)) return { results, errorDetails, found: false };

	try {
		const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
		results.total = report.numTotalTests ?? 0;
		results.passed = report.numPassedTests ?? 0;
		results.failed = report.numFailedTests ?? 0;
		results.skipped = (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0);

		for (const file of report.testResults ?? []) {
			// A file that fails to load (e.g. syntax error in the student's code) has no tests, only a message
			if (file.status === 'failed' && !(file.assertionResults ?? []).length && file.message) {
				errorDetails.push({ title: 'Test file could not run', message: cleanVitestError(file.message, projectRoot) });
			}
			for (const t of file.assertionResults ?? []) {
				if (t.status === 'passed') results.passedTests.push(t.title);
				else if (t.status === 'failed') {
					results.failedTests.push(t.title);
					errorDetails.push({ title: t.title, message: cleanVitestError((t.failureMessages ?? [])[0], projectRoot) });
				}
				else results.skippedTests.push(t.title);
			}
		}
	} catch (e) {
		console.error('Failed to read Vitest report:', e);
	} finally {
		fs.rmSync(reportPath, { force: true });
	}

	return { results, errorDetails, found: true };
}

// Builds the text shown in the student's Terminal box instead of the raw Vitest output.
function buildReactTerminalOutput(results: any, errorDetails: { title: string; message: string }[], duration: string): string {
	const lines = [`Tests run: ${results.total}   Passed: ${results.passed}   Failed: ${results.failed}   Time: ${duration}s`, ''];

	if (errorDetails.length === 0 && results.failed === 0) {
		lines.push('✓ All test cases passed.');
	}
	for (const e of errorDetails) {
		lines.push(`✕ ${e.title}`);
		if (e.message) lines.push(e.message.split('\n').map(l => '  ' + l).join('\n'));
		lines.push('');
	}

	return lines.join('\n').trimEnd();
}

function cleanAuthToken(t: string | undefined): string {
	if (!t) return '';
	let cleaned = t.trim();
	if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
		cleaned = cleaned.substring(1, cleaned.length - 1);
	}
	if (cleaned.startsWith('Bearer ')) {
		cleaned = cleaned.substring(7).trim();
	}
	return cleaned;
}

function isValidZipBuffer(buf: any): boolean {
	if (!buf || buf.byteLength < 4) return false;
	const bytes = new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer || buf);
	return bytes[0] === 0x50 && bytes[1] === 0x4B; // 'PK' magic bytes
}

const testcaseClient = axios.create();

async function downloadProjectTestcase(backend_url: string, payload: any, token: string): Promise<any> {
	const authToken = cleanAuthToken(token) || 'AmypoToken';
	const cleanBase = backend_url.replace(/\/+$/, '');
	const fullUrl = `${cleanBase}/project-testcase`;

	console.log('====================================================');
	console.log(`[Amypo Testcase] Request URL: ${fullUrl}`);
	console.log(`[Amypo Testcase] Question ID: ${payload.question_id} | QB: ${payload.qb_name}`);
	console.log('====================================================');

	const tryReq = async (auth: string) => {
		const headers = {
			'Accept': 'application/json',
			'Authorization': `Bearer ${auth}`,
			'x-client-key': '9f3a7c1d5e8b2a6f4c0d7e1b9a3f6c8d2e5a7b1c4d9f0e6a3b8c2d5f7a1e9c0'
		};

		// 1. Try multipart/form-data (portal standard)
		try {
			const formData = new FormData();
			formData.append('question_id', String(payload.question_id));
			formData.append('qb_name', String(payload.qb_name));

			const res = await testcaseClient.post(fullUrl, formData, {
				headers,
				responseType: 'arraybuffer',
				timeout: 30000
			});
			if (res.status === 200 && isValidZipBuffer(res.data)) {
				return res;
			}
		} catch (e: any) {
			// Fallback to JSON payload if form-data fails
		}

		// 2. Fallback to application/json
		return testcaseClient.post(
			fullUrl,
			payload,
			{
				headers: { ...headers, 'Content-Type': 'application/json' },
				responseType: 'arraybuffer',
				timeout: 30000
			}
		);
	};

	// 1. Try with active token if provided
	if (authToken && authToken !== 'AmypoToken') {
		try {
			const res = await tryReq(authToken);
			if (res.status === 200 && isValidZipBuffer(res.data)) {
				console.log(`[Amypo Testcase] ✓ SUCCESS: Downloaded testcases from: ${fullUrl} | Size: ${(res.data.byteLength / 1024).toFixed(1)} KB`);
				return res;
			}
		} catch (e: any) {
			console.warn(`[Amypo Testcase] Fetch failed on ${fullUrl} with user token (status: ${e?.response?.status ?? e.message})`);
		}
	}

	// 2. Try with AmypoToken master token on the same server
	try {
		const res = await tryReq('AmypoToken');
		if (res.status === 200 && isValidZipBuffer(res.data)) {
			console.log(`[Amypo Testcase] ✓ SUCCESS: Downloaded testcases from: ${fullUrl} | Size: ${(res.data.byteLength / 1024).toFixed(1)} KB`);
			return res;
		}
	} catch (e: any) {
		console.warn(`[Amypo Testcase] Fetch failed on ${fullUrl} with AmypoToken (status: ${e?.response?.status ?? e.message})`);
	}

	// If failed on this server, FAIL IMMEDIATELY. Strict server isolation — no fallback across environments!
	throw new Error(`Failed to fetch valid testcase zip from ${fullUrl}`);
}

export async function verifySpringBoot(request: VerificationRequest) {
	let token = request.token || 'AmypoToken';

	const { project_path, question_id, qb_name, backend_url } = request;
	const localDestPath = path.join(project_path, 'src', 'test', 'java', 'com', 'example', 'demo');
	const localDeletePath = path.join(project_path, 'src', 'test');

	try {
		await hideTestFolder(project_path, '**/src/test', 'src/test');
		console.log('Fetching testcases from:', backend_url);

		const payload = {
			question_id: question_id,
			qb_name: qb_name,
		};

		console.log("payload", payload);

		// Step 1: Fetch test cases from API with fallback
		const response = await downloadProjectTestcase(backend_url, payload, token);

		if (response.status !== 200) {
			throw new Error(`Failed to fetch testcase from backend. Status: ${response.status}`);
		}

		console.log('✓ Testcase fetched successfully');

		// Step 2: Extract directly to application test directory
		if (!fs.existsSync(localDestPath)) {
			fs.mkdirSync(localDestPath, { recursive: true });
		}

		const zipFilePath = path.join(project_path, 'testcases.zip');
		fs.writeFileSync(zipFilePath, Buffer.from(response.data));

		try {
			await extract(zipFilePath, { dir: path.resolve(localDestPath) });
			console.log('✓ Files extracted to project test directory');
		} catch (extractErr) {
			console.error('Failed to extract zip:', extractErr);
			throw new Error('Testcase extraction failed. Please ensure you have sufficient permissions.');
		} finally {
			if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
		}

		// Step 3: Run Maven tests locally
		const projectRoot = project_path;
		console.log('🧪 Running Maven tests in:', projectRoot);

		const testStartTime = Date.now();
		// Maven clean test command - may take time
		const { stdout, stderr, exitCode } = await execAllowFail(`mvn clean test`, {
			cwd: projectRoot,
			maxBuffer: 50 * 1024 * 1024,
			timeout: 480000 // 8 minutes
		});

		const testDuration = ((Date.now() - testStartTime) / 1000).toFixed(2);
		const fullOutput = `${stdout}${stderr ? '\n' + stderr : ''}`;
		const testResults = parseTestResults(stdout);

		console.log(`✓ Tests completed in ${testDuration} seconds`);

		// Step 4: Cleanup test files
		if (fs.existsSync(localDeletePath)) {
			fs.rmSync(localDeletePath, { recursive: true, force: true });
			console.log('✓ Local test files cleaned up');
		}

		if (request.testcase_count && request.testcase_count > 0) {
			testResults.total = request.testcase_count;
			if (testResults.passed > 0) {
				testResults.passed = Math.max(0, testResults.total - testResults.failed - testResults.skipped - testResults.errors);
			} else {
				testResults.passed = 0;
				testResults.failed = testResults.total;
			}
		}

		return {
			success: exitCode === 0 && testResults.total > 0,
			message: exitCode === 0 ? 'Test cases executed successfully' : 'Tests execution failed',
			test_results: testResults,
			full_terminal_output: fullOutput
		};

	} catch (error: any) {
		console.error('Error in verifySpringBoot:', error);
		if (fs.existsSync(localDeletePath)) {
			fs.rmSync(localDeletePath, { recursive: true, force: true });
		}
		throw error;
	} finally {
		await unhideTestFolder(project_path, '**/src/test', 'src/test');
	}
}

export async function verifyReact(request: VerificationRequest) {
	let token = request.token || 'AmypoToken';
	const { project_path, question_id, qb_name, backend_url } = request;
	const localDestPath = path.join(project_path, 'src', 'testcase');
	const localDeletePath = localDestPath;

	try {
		await hideTestFolder(project_path, '**/src/testcase', 'src/testcase');
		console.log('Fetching testcases from:', backend_url);
		const payload = {
			question_id: question_id,
			qb_name: qb_name,
		};

		// Step 1: Fetch test cases from API with fallback
		const response = await downloadProjectTestcase(backend_url, payload, token);

		console.log('✓ Testcase fetched successfully');

		// Step 2: Extract directly to application test directory
		if (!fs.existsSync(localDestPath)) {
			fs.mkdirSync(localDestPath, { recursive: true });
		}

		const zipFilePath = path.join(project_path, 'testcases_react.zip');
		fs.writeFileSync(zipFilePath, Buffer.from(response.data));

		try {
			await extract(zipFilePath, { dir: path.resolve(localDestPath) });
			console.log('✓ Files extracted to project test directory');
		} catch (extractErr) {
			console.error('Failed to extract zip:', extractErr);
			throw new Error('Testcase extraction failed. Please ensure you have sufficient permissions.');
		} finally {
			if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
		}

		// Step 3: Run React tests locally
		const projectRoot = project_path;
		console.log('🧪 Running React tests in:', projectRoot);

		const testStartTime = Date.now();
		const reportPath = path.join(os.tmpdir(), `amypo-react-${Date.now()}.json`);
		const testCmd = `npx vitest run src/testcase --reporter=json --outputFile="${reportPath}"`;

		const { stdout, stderr, exitCode } = await execAllowFail(testCmd, { cwd: projectRoot });
		const testDuration = ((Date.now() - testStartTime) / 1000).toFixed(2);
		const testSuccess = exitCode === 0;

		const { results: parsedResults, errorDetails, found: reportFound } = readVitestReport(reportPath, projectRoot);

		console.log(`✓ Tests completed in ${testDuration} seconds`);

		// Step 4: Cleanup test files
		if (fs.existsSync(localDeletePath)) {
			fs.rmSync(localDeletePath, { recursive: true, force: true });
			console.log('✓ Local test files cleaned up');
		}

		if (request.testcase_count && request.testcase_count > 0) {
			parsedResults.total = request.testcase_count;
			if (parsedResults.passed > 0) {
				parsedResults.passed = Math.max(0, parsedResults.total - parsedResults.failed);
			} else {
				parsedResults.passed = 0;
				parsedResults.failed = parsedResults.total;
			}
		}

		// No report means Vitest itself could not start (missing install, broken config) —
		// show its own error, minus the temp report path.
		const fullOutput = reportFound
			? buildReactTerminalOutput(parsedResults, errorDetails, testDuration)
			: `Tests could not be run.\n\n${stdout || ''}${stderr ? '\n' + stderr : ''}`.split(reportPath).join('').trim();

		return {
			success: testSuccess,
			message: testSuccess ? 'Test cases executed successfully' : 'Tests execution failed',
			test_results: parsedResults,
			full_terminal_output: fullOutput
		};

	} catch (error: any) {
		console.error('Error in verifyReact:', error);
		if (fs.existsSync(localDeletePath)) {
			fs.rmSync(localDeletePath, { recursive: true, force: true });
		}
		throw error;
	} finally {
		await unhideTestFolder(project_path, '**/src/testcase', 'src/testcase');
	}
}

export async function verifyReactSpring(request: VerificationRequest) {
	let token = request.token || 'AmypoToken';
	const { project_path, question_id, qb_name, backend_url } = request;
	const springDeletePath = path.join(project_path, 'backend', 'src', 'test');
	const reactDeletePath = path.join(project_path, 'frontend', 'src', 'testcase');

	try {
		await hideTestFolder(project_path, '**/src/test', 'backend/src/test');
		await hideTestFolder(project_path, '**/src/testcase', 'frontend/src/testcase');

		console.log('Fetching fullstack testcases from:', backend_url);
		const payload = {
			question_id: question_id,
			qb_name: qb_name,
		};

		// Step 1: Fetch test cases from API with fallback
		const response = await downloadProjectTestcase(backend_url, payload, token);

		console.log('✓ Fullstack Testcase fetched successfully');

		const zipFilePath = path.join(project_path, 'testcases_fullstack.zip');
		fs.writeFileSync(zipFilePath, Buffer.from(response.data));

		const tempExtractPath = path.join(project_path, 'temp_testcases');
		if (!fs.existsSync(tempExtractPath)) fs.mkdirSync(tempExtractPath, { recursive: true });

		try {
			await extract(zipFilePath, { dir: path.resolve(tempExtractPath) });
			console.log('✓ Files extracted to temporary directory');

			// Move Backend tests to demo/src/test
			let springSrc = path.join(tempExtractPath, 'src', 'test');
			if (!fs.existsSync(springSrc)) springSrc = path.join(tempExtractPath, 'backend', 'src', 'test');
			if (!fs.existsSync(springSrc)) springSrc = path.join(tempExtractPath, 'demo', 'src', 'test');
			console.log(`Checking springSrc: ${springSrc} - Exists: ${fs.existsSync(springSrc)}`);

			if (fs.existsSync(springSrc)) {
				if (fs.existsSync(springDeletePath)) fs.rmSync(springDeletePath, { recursive: true, force: true });
				fs.mkdirSync(path.dirname(springDeletePath), { recursive: true });
				fs.renameSync(springSrc, springDeletePath);
				console.log('✓ Backend tests moved to demo directory');
			} else {
				console.warn('⚠️ No backend tests found in any of the expected paths.');
			}

			// Move Frontend tests to reactapp/src/testcase
			let reactSrc = path.join(tempExtractPath, 'src', 'testcase');
			if (!fs.existsSync(reactSrc)) reactSrc = path.join(tempExtractPath, 'frontend', 'src', 'testcase');
			if (!fs.existsSync(reactSrc)) reactSrc = path.join(tempExtractPath, 'reactapp', 'src', 'testcase');
			console.log(`Checking reactSrc: ${reactSrc} - Exists: ${fs.existsSync(reactSrc)}`);

			if (fs.existsSync(reactSrc)) {
				if (fs.existsSync(reactDeletePath)) fs.rmSync(reactDeletePath, { recursive: true, force: true });
				fs.mkdirSync(path.dirname(reactDeletePath), { recursive: true });
				fs.renameSync(reactSrc, reactDeletePath);
				console.log('✓ Frontend tests moved to reactapp directory');
			} else {
				console.warn('⚠️ No frontend tests found in any of the expected paths. Listing files in tempExtractPath:');
				try {
					// Recursively list all files to see the structure
					const listFiles = (dir: string, base = ''): string[] => {
						const entries = fs.readdirSync(dir, { withFileTypes: true });
						return entries.flatMap(entry => {
							const relPath = path.join(base, entry.name);
							if (entry.isDirectory()) {
								return [relPath + '/', ...listFiles(path.join(dir, entry.name), relPath)];
							}
							return [relPath];
						});
					};
					const allFiles = listFiles(tempExtractPath);
					console.log('Extracted structure:\n' + allFiles.join('\n'));
				} catch (e) {
					console.error('Failed to list files:', e);
				}
			}
		} catch (extractErr) {
			console.error('Failed to extract fullstack zip:', extractErr);
			throw new Error('Testcase extraction failed. Please ensure you have sufficient permissions.');
		} finally {
			if (fs.existsSync(tempExtractPath)) fs.rmSync(tempExtractPath, { recursive: true, force: true });
			if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
		}

		console.log('🧪 Running Fullstack tests');
		const testStartTime = Date.now();

		// 1. SPRING BOOT
		const springRoot = path.join(project_path, 'backend');
		const springExec = await execAllowFail(`mvn clean test`, { cwd: springRoot, maxBuffer: 50 * 1024 * 1024, timeout: 480000 });
		const springResults = parseTestResults(springExec.stdout);

		// 2. REACT
		const reactRoot = path.join(project_path, 'frontend');
		let reactExec = { stdout: '', stderr: '', exitCode: 0 };
		let reactResults = parseReactTestResults('');

		if (fs.existsSync(reactRoot)) {
			const reactTestCmd = `npm test -- src/testcase --watchAll=false`;
			reactExec = await execAllowFail(reactTestCmd, { cwd: reactRoot, maxBuffer: 50 * 1024 * 1024, timeout: 300000 });
			reactResults = parseReactTestResults(`${reactExec.stdout || ''}${reactExec.stderr ? '\n' + reactExec.stderr : ''}`);
		} else {
			reactExec.stdout = "No 'reactapp' directory found to run React tests.\n";
		}

		const testDuration = ((Date.now() - testStartTime) / 1000).toFixed(2);
		console.log(`✓ Fullstack Tests completed in ${testDuration} seconds`);

		let total = springResults.total + reactResults.total;
		if (request.testcase_count && request.testcase_count > 0) {
			total = request.testcase_count;
		}
		let passed = springResults.passed + reactResults.passed;
		let failed = (springResults.passed > 0 ? springResults.failed + springResults.skipped + springResults.errors : springResults.total > 0 ? springResults.total : total - reactResults.total) + (reactResults.passed > 0 ? reactResults.failed : reactResults.total > 0 ? reactResults.total : total - springResults.total);
		const skipped = springResults.skipped + reactResults.skipped;
		const errors = springResults.errors + reactResults.errors;

		console.log('failed', failed, 'reactResults', reactResults);
		console.log('failed', failed, 'springResults', springResults);
		console.log('request', request);



		const passedTests = [...springResults.passedTests, ...reactResults.passedTests];
		const failedTests = [...springResults.failedTests, ...reactResults.failedTests];
		const skippedTests = [...springResults.skippedTests, ...reactResults.skippedTests];
		const errorTests = [...springResults.errorTests, ...reactResults.errorTests];

		const aggregatedResults = {
			total, passed, failed, skipped, errors, passedTests, failedTests, skippedTests, errorTests
		};

		const success = springExec.exitCode === 0 && reactExec.exitCode === 0 && (springResults.total > 0 || reactResults.total > 0);

		if (request.testcase_count && request.testcase_count > 0) {
			aggregatedResults.total = request.testcase_count;
			if (aggregatedResults.passed > 0) {
				aggregatedResults.passed = Math.max(0, aggregatedResults.total - aggregatedResults.failed);
			} else {
				aggregatedResults.passed = 0;
				aggregatedResults.failed = aggregatedResults.total;
			}
		}

		const fullOutput = `======= SPRING BOOT =======\n${springExec.stdout}\n${springExec.stderr}\n\n======= REACT =======\n${reactExec.stdout}\n${reactExec.stderr}`;

		if (fs.existsSync(springDeletePath)) fs.rmSync(springDeletePath, { recursive: true, force: true });
		if (fs.existsSync(reactDeletePath)) fs.rmSync(reactDeletePath, { recursive: true, force: true });

		return {
			success: success,
			message: success ? 'Test cases executed successfully' : 'Tests execution failed',
			test_results: aggregatedResults,
			spring_results: springResults,
			react_results: reactResults,
			spring_terminal_output: springExec.stdout + '\\n' + springExec.stderr,
			react_terminal_output: reactExec.stdout + '\\n' + reactExec.stderr,
			full_terminal_output: fullOutput
		};

	} catch (error: any) {
		console.error('Error in verifyFullStack:', error);
		let details = '';
		if (error.response && error.response.data) {
			details = Buffer.isBuffer(error.response.data) ? error.response.data.toString() : error.response.data;
			console.error('Backend 422 details:', details);
		}

		throw new Error(details ? `${error.message}: ${details} ` : error.message);
	} finally {
		await unhideTestFolder(project_path, '**/src/test', 'backend/src/test');
		await unhideTestFolder(project_path, '**/src/testcase', 'frontend/src/testcase');
		const zipFilePath = path.join(project_path, 'testcases_fullstack.zip');
		const tempExtractPath = path.join(project_path, 'temp_testcases');

		try {
			if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
			if (fs.existsSync(tempExtractPath)) fs.rmSync(tempExtractPath, { recursive: true, force: true });
			if (fs.existsSync(springDeletePath)) fs.rmSync(springDeletePath, { recursive: true, force: true });
			if (fs.existsSync(reactDeletePath)) fs.rmSync(reactDeletePath, { recursive: true, force: true });
		} catch (cleanupErr) {
			console.warn('Failed to cleanup temporary test files:', cleanupErr);
		}
	}
}

export async function verifySelenium(request: VerificationRequest) {
	let token = request.token || 'AmypoToken';
	const { project_path, question_id, backend_url, qb_name } = request;
	console.log(`[Amypo] Starting Local Selenium Verification for Question: ${question_id}`);
	console.log(`[Amypo] project path: ${project_path}`);

	const localTestcaseDir = path.join(project_path, 'amypo_selenium_testcases');

	try {
		await hideTestFolder(project_path, '**/amypo_selenium_testcases', 'amypo_selenium_testcases');

		// Step 1: Download JSON testing configuration with fallback
		const response = await downloadProjectTestcase(backend_url, {
			question_id: question_id,
			qb_name: qb_name
		}, token);

		if (response.status !== 200) {
			throw new Error(`Failed to fetch testcase from backend.`);
		}

		if (!fs.existsSync(localTestcaseDir)) {
			fs.mkdirSync(localTestcaseDir, { recursive: true });
		}

		const zipFilePath = path.join(project_path, 'selenium_testcases.zip');
		fs.writeFileSync(zipFilePath, Buffer.from(response.data));

		try {
			await extract(zipFilePath, { dir: path.resolve(localTestcaseDir) });
			console.log('✓ Files extracted to project test directory');
		} catch (extractErr) {
			throw new Error('Testcase extraction failed.');
		} finally {
			if (fs.existsSync(zipFilePath)) fs.unlinkSync(zipFilePath);
		}

		// Step 2: Ensure testcase json is found
		const files = fs.readdirSync(localTestcaseDir);
		const jsonFile = files.find(f => f.endsWith('.json'));
		if (!jsonFile) {
			throw new Error("No JSON test case file found in the zip.");
		}

		const testCaseConfigContent = fs.readFileSync(path.join(localTestcaseDir, jsonFile), 'utf8');
		const testCaseConfig = JSON.parse(testCaseConfigContent);

		// Step 3: Run Maven tests locally
		const projectRoot = project_path;
		console.log('🧪 Running Selenium tests in:', projectRoot);

		const { stdout, stderr } = await execAllowFail(`mvn clean test`, {
			cwd: projectRoot,
			maxBuffer: 50 * 1024 * 1024,
			timeout: 480000
		});

		let fullLogData = stdout + '\n' + stderr;
		// Optionally append specific log files if available (e.g. logs/test-execution.log)
		const logFilePath = path.join(projectRoot, 'logs', 'test-execution.log');
		if (fs.existsSync(logFilePath)) {
			const extraLog = fs.readFileSync(logFilePath, 'utf8');
			fullLogData += '\n--- EXTERNAL LOG FILE ---\n' + extraLog;
		}

		// Step 4: Verification logic against JSON mapped patterns
		const results = {
			total: testCaseConfig.testcase.length,
			passed: 0,
			failed: 0,
			skipped: 0,
			errors: 0,
			passedTests: [] as string[],
			failedTests: [] as string[],
			skippedTests: [] as string[],
			errorTests: [] as string[]
		};

		for (const tc of testCaseConfig.testcase) {
			let passed = true;
			if (tc.patterns && tc.patterns.length > 0) {
				for (const pattern of tc.patterns) {
					// FIX: Use single backslash escapes so the regex receives the correct sequences.
					let cleanPattern = pattern
						.split('[').join('\\[')
						.split(']').join('\\]')
						.split('(').join('\\(')
						.split(')').join('\\)');

					cleanPattern = cleanPattern
						.split(' :').join('\\s*:\\s*')
						.split(': ').join('\\s*:\\s*');

					try {
						const regex = new RegExp(cleanPattern);
						if (!regex.test(fullLogData)) {
							passed = false;
							break;
						}
					} catch (e) {
						// Fallback to exact literal match if regex creation fails
						if (!fullLogData.includes(pattern)) {
							passed = false;
							break;
						}
					}
				}
			}

			if (passed && tc.file_check) {
				const checkPath = path.join(projectRoot, tc.file_check.path);
				if (!fs.existsSync(checkPath)) {
					passed = false;
				} else if (tc.file_check.contains) {
					try {
						const fileContent = fs.readFileSync(checkPath, 'utf8');
						if (!fileContent.includes(tc.file_check.contains)) {
							passed = false;
						}
					} catch (e) {
						passed = false;
					}
				}
			}

			if (passed) {
				results.passed++;
				results.passedTests.push(`${tc.description} - PASS`);
			} else {
				results.failed++;
				results.failedTests.push(`${tc.description} - FAIL`);
			}
		}

		// Step 5: Cleanup testcase directory
		if (fs.existsSync(localTestcaseDir)) {
			fs.rmSync(localTestcaseDir, { recursive: true, force: true });
			console.log('✓ Local testcase rules cleaned up');
		}

		if (request.testcase_count && request.testcase_count > 0) {
			results.total = request.testcase_count;
			if (results.passed > 0) {
				results.passed = Math.max(0, results.total - results.failed);
			} else {
				results.passed = 0;
				results.failed = results.total;
			}
		}

		return {
			success: results.failed === 0 && results.total > 0,
			message: results.failed === 0 ? 'Selenium Test cases executed successfully' : 'Selenium Tests execution failed',
			test_results: results,
			full_terminal_output: `- - - SELENIUM WEBDRIVER EXECUTION OUTPUT - - -\n${stdout}\n${stderr}`
		};

	} catch (error: any) {
		console.error('[Amypo] Local verification failed:', error);
		if (fs.existsSync(localTestcaseDir)) {
			fs.rmSync(localTestcaseDir, { recursive: true, force: true });
		}
		const seleniumTests = path.join(project_path, 'amypo_selenium_testcases');
		if (fs.existsSync(seleniumTests)) fs.rmSync(seleniumTests, { recursive: true, force: true });
		throw error;
	} finally {
		await unhideTestFolder(project_path, '**/amypo_selenium_testcases', 'amypo_selenium_testcases');
	}
}
