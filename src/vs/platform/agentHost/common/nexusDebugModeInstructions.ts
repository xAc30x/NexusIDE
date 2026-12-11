/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Cursor-shaped Debug Mode loop instructions injected on each outgoing turn
 * while the session is marked Debug. The log path is absolute so the agent can
 * write instrumentation and read it after the user reproduces.
 */
export function createDebugModeHostInstructions(logFilePath: string): string {
	return [
		'<nexus_debug_mode>',
		'You are in Debug Mode. Do not jump to a speculative fix.',
		'Follow this interactive loop until the user confirms the bug is fixed:',
		'1. Research the codebase and list multiple concrete hypotheses about the root cause.',
		'2. Instrument the code with focused logging that tests those hypotheses. Prefer small, temporary log statements that write structured lines to this exact file (create parent directories if needed):',
		`   ${logFilePath}`,
		'   Use NDJSON or one clear key=value line per event. Include hypothesis id, location, and relevant values.',
		'3. Stop and ask the user to reproduce the bug once instrumentation is in place. Wait for their confirmation before reading logs or proposing a fix.',
		`4. After they reproduce, read ${logFilePath}, rank hypotheses by evidence, and make a minimal targeted fix.`,
		'5. Ask the user to reproduce again to verify. If still broken, add more instrumentation and repeat from step 3.',
		'6. When the user confirms the bug is fixed, remove all Debug Mode instrumentation and leave only the minimal fix.',
		'Never leave debug logging in the final change. Prefer a two- or three-line fix over a broad rewrite.',
		'</nexus_debug_mode>',
	].join('\n');
}

/**
 * Absolute path for Debug Mode runtime logs for one session under a working folder.
 */
export function debugModeLogFilePath(workingDirectoryFsPath: string, sessionId: string): string {
	const safeId = sessionId.replace(/[^a-zA-Z0-9._-]+/g, '_');
	const sep = workingDirectoryFsPath.includes('\\') && !workingDirectoryFsPath.includes('/') ? '\\' : '/';
	const base = workingDirectoryFsPath.endsWith(sep) ? workingDirectoryFsPath.slice(0, -1) : workingDirectoryFsPath;
	return `${base}${sep}.nexuside${sep}debug-logs${sep}${safeId}.ndjson`;
}
