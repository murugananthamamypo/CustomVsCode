/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Cross-platform build: uses esbuild's JS API instead of running node_modules/esbuild/bin/esbuild,
// which is a JS shim on Windows but a native binary on Linux/macOS.
import * as esbuild from 'esbuild';

const options = {
	entryPoints: ['src/extension.ts'],
	bundle: true,
	outfile: 'out/extension.js',
	external: ['vscode'],
	platform: 'node',
};

if (process.argv.includes('--watch')) {
	const ctx = await esbuild.context(options);
	await ctx.watch();
	console.log('Watching for changes...');
} else {
	await esbuild.build(options);
}
