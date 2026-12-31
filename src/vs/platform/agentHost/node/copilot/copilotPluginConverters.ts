/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import type { CustomAgentConfig, MCPServerConfig, SessionHooks } from '@microsoft/copilot-sdk';
import { StringSHA1 } from '../../../../base/common/hash.js';
import { Schemas } from '../../../../base/common/network.js';
import { dirname } from '../../../../base/common/path.js';
import { OperatingSystem, OS } from '../../../../base/common/platform.js';
import { joinPath, relativePath } from '../../../../base/common/resources.js';
import { escapeRegExpCharacters } from '../../../../base/common/strings.js';
import { URI } from '../../../../base/common/uri.js';
import { parseFrontMatter, type MarkdownNode, type YamlNode } from '../../../../base/common/yaml.js';
import { IFileService } from '../../../files/common/files.js';
import { toCopilotMcpServerConfiguration } from '../../../mcp/common/mcpCopilotConfiguration.js';
import { McpServerType, type IMcpServerConfiguration } from '../../../mcp/common/mcpPlatformTypes.js';
import product from '../../../product/common/product.js';
import { resolveAgentDisableModelInvocation, type IMcpServerDefinition, type INamedPluginResource, type IParsedHookCommand, type IParsedHookGroup, type IParsedPlugin } from '../../../agentPlugins/common/pluginParsers.js';
import type { ChildCustomization } from '../../common/state/protocol/state.js';
import { CLIENT_TOOL_SEARCH_REFERENCE_NAME, RUNTIME_TOOL_SEARCH_TOOL_NAME } from '../../common/toolSearchConstants.js';
import { resolveMcpServerWorkingDirectory } from '../shared/mcpServerWorkingDirectory.js';

type PreToolUseHookInput = Parameters<NonNullable<SessionHooks['onPreToolUse']>>[0];
type PreToolUseHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onPreToolUse']>>>;
type PostToolUseHookInput = Parameters<NonNullable<SessionHooks['onPostToolUse']>>[0];
type PostToolUseHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onPostToolUse']>>>;
type PostToolUseHookResult = Exclude<PostToolUseHookOutput, void>;
type PostToolUseFailureHookInput = Parameters<NonNullable<SessionHooks['onPostToolUseFailure']>>[0];
type PostToolUseFailureHookOutput = Exclude<Awaited<ReturnType<NonNullable<SessionHooks['onPostToolUseFailure']>>>, void>;
type UserPromptSubmittedHookInput = Parameters<NonNullable<SessionHooks['onUserPromptSubmitted']>>[0];
type UserPromptTransformedHookInput = Parameters<NonNullable<SessionHooks['onUserPromptTransformed']>>[0];
type SessionStartHookInput = Parameters<NonNullable<SessionHooks['onSessionStart']>>[0];
type SessionStartHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onSessionStart']>>>;
type SessionEndHookInput = Parameters<NonNullable<SessionHooks['onSessionEnd']>>[0];
type ErrorOccurredHookInput = Parameters<NonNullable<SessionHooks['onErrorOccurred']>>[0];
type PreMcpToolCallHookInput = Parameters<NonNullable<SessionHooks['onPreMcpToolCall']>>[0];
type PreMcpToolCallHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onPreMcpToolCall']>>>;
type AgentStopHookInput = Parameters<NonNullable<SessionHooks['onAgentStop']>>[0];
type AgentStopHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onAgentStop']>>>;
type SubagentStopHookInput = Parameters<NonNullable<SessionHooks['onSubagentStop']>>[0];
type SubagentStopHookOutput = Awaited<ReturnType<NonNullable<SessionHooks['onSubagentStop']>>>;

/** The SDK-registered name for a client tool; only the tool-search tool differs. */
export function toSdkClientToolName(name: string): string {
	return name === CLIENT_TOOL_SEARCH_REFERENCE_NAME ? RUNTIME_TOOL_SEARCH_TOOL_NAME : name;
}

// ---------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------

/**
 * Converts parsed MCP server definitions into the SDK's `mcpServers` config.
 */
export function toSdkMcpServers(defs: readonly IMcpServerDefinition[]): Record<string, MCPServerConfig> {
	const result: Record<string, MCPServerConfig> = {};
	for (const def of defs) {
		result[def.name] = toSdkMcpServer(def.name, def.configuration, def.defaultCwd);
	}
	return result;
}

/**
 * Converts root MCP server config maps into the SDK's `mcpServers` config.
 *
 * The map originates from user-controlled root config, where the schema cannot
 * express per-entry validation (no `additionalProperties`). Entries are
 * therefore treated as `unknown` and silently skipped unless they match one of
 * the two supported shapes (`stdio` with a `command`, or `http` with a `url`),
 * so a malformed entry can't surface as `command`/`url: undefined` in the SDK
 * config.
 */
export function toSdkMcpServersFromConfigMap(servers: Record<string, unknown>): Record<string, MCPServerConfig> {
	const result: Record<string, MCPServerConfig> = {};
	for (const [name, config] of Object.entries(servers)) {
		if (isSupportedMcpServerConfiguration(config)) {
			result[name] = toSdkMcpServer(name, config);
		}
	}
	return result;
}

/**
 * Narrows an untrusted value to a supported {@link IMcpServerConfiguration}:
 * a `stdio` server with a string `command`, or an `http` server with a string
 * `url`.
 */
function isSupportedMcpServerConfiguration(value: unknown): value is IMcpServerConfiguration {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const candidate = value as { type?: unknown; command?: unknown; url?: unknown };
	if (candidate.type === McpServerType.LOCAL) {
		return typeof candidate.command === 'string';
	}
	if (candidate.type === McpServerType.REMOTE) {
		return typeof candidate.url === 'string';
	}
	return false;
}

function toSdkMcpServer(_name: string, config: IMcpServerConfiguration, defaultCwd?: URI): MCPServerConfig {
	return toCopilotMcpServerConfiguration(config, config.type === McpServerType.LOCAL ? resolveMcpServerWorkingDirectory(config.cwd, defaultCwd) : undefined);
}

// ---------------------------------------------------------------------------
// Custom agents
// ---------------------------------------------------------------------------

/** A forwarded definition with an optional SDK name resolved from its logical plugin source. */
export interface ISdkCustomAgentResource extends INamedPluginResource {
	readonly sdkName?: string;
}

/** Keeps forwarded SDK identities independent of authored names and materialized cache locations. */
export function getSdkCustomAgentName(uri: URI, plugin?: { readonly sourceUri?: URI; readonly pluginDir?: URI; readonly resourceDir?: URI }): string {
	const root = plugin?.pluginDir ?? plugin?.resourceDir;
	const relative = root && plugin?.sourceUri ? relativePath(root, uri) : undefined;
	const identity = relative !== undefined && plugin?.sourceUri ? joinPath(plugin.sourceUri, relative) : uri;
	const hash = new StringSHA1();
	hash.update(identity.toString());
	return `vscode-agent-${hash.digest()}`;
}

const customAgentReasoningEfforts = ['low', 'medium', 'high', 'xhigh', 'max'] as const satisfies readonly NonNullable<CustomAgentConfig['reasoningEffort']>[];
type CustomAgentReasoningEffort = (typeof customAgentReasoningEfforts)[number];

/** Runtime custom-agent fields not yet declared by the SDK. */
interface ICopilotCustomAgentConfig extends CustomAgentConfig {
	readonly disableModelInvocation?: true;
}

function isCustomAgentReasoningEffort(value: string | undefined): value is CustomAgentReasoningEffort {
	return customAgentReasoningEfforts.some(reasoningEffort => reasoningEffort === value);
}

function yamlNodeToValue(node: YamlNode): unknown {
	if (node.type === 'scalar') {
		if (node.format !== 'none') {
			return node.value;
		}
		if (node.value === 'true') {
			return true;
		}
		if (node.value === 'false') {
			return false;
		}
		if (node.value === 'null' || node.value === '~') {
			return null;
		}
		if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(node.value)) {
			return Number(node.value);
		}
		return node.value;
	}
	if (node.type === 'sequence') {
		return node.items.map(yamlNodeToValue);
	}
	return Object.fromEntries(node.properties.map(property => [property.key.value, yamlNodeToValue(property.value)]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getCustomAgentHooks(md: MarkdownNode): CustomAgentConfig['hooks'] {
	if (md.header?.type !== 'map') {
		return undefined;
	}
	const hooksNode = md.header.properties.find(property => property.key.value === 'hooks')?.value;
	if (!hooksNode || hooksNode.type !== 'map') {
		return undefined;
	}

	const hooks: [string, Record<string, unknown>[]][] = [];
	for (const property of hooksNode.properties) {
		if (property.value.type !== 'sequence') {
			continue;
		}
		const commands: Record<string, unknown>[] = [];
		for (const item of property.value.items) {
			const command = yamlNodeToValue(item);
			if (!isRecord(command)) {
				continue;
			}
			commands.push(command);
		}
		if (commands.length > 0) {
			hooks.push([property.key.value, commands]);
		}
	}
	return hooks.length > 0 ? Object.fromEntries(hooks) : undefined;
}

/** Whether a custom agent file declares hooks in its frontmatter. */
export function customAgentFileDeclaresHooks(content: string): boolean {
	const md = parseFrontMatter(content);
	return !!md && getCustomAgentHooks(md) !== undefined;
}

function customAgentDescription(name: string, description?: string): string {
	return (description ? `${name}: ${description}` : name).replace(/\s+/g, ' ').trim();
}

/**
 * Converts parsed plugin agents into the SDK's `customAgents` config.
 *
 * Each agent file is read and (when present) its YAML frontmatter is parsed:
 *  - `name` is derived from the resource URI; `displayName` retains the authored name.
 *  - `description` includes the authored name on one line so the model can discover the agent.
 *  - Extension-qualified `tools` references are translated to their SDK registration names;
 *    an empty / missing array becomes `null` so the SDK grants the agent access to all tools.
 *  - `reasoning-effort` is forwarded when it is a supported runtime value.
 *  - `prompt` is the markdown body that follows the frontmatter (or the
 *    full file content when there is no frontmatter).
 */
export async function toSdkCustomAgents(
	agents: readonly ISdkCustomAgentResource[],
	fileService: IFileService,
	availableModelIds?: ReadonlySet<string>,
	clientToolNames?: ReadonlyMap<string, string>,
	includeHooks = true,
): Promise<ICopilotCustomAgentConfig[]> {
	const configs: ICopilotCustomAgentConfig[] = [];
	for (const agent of agents) {
		try {
			const content = await fileService.readFile(agent.uri);
			const raw = content.value.toString();
			const md = parseFrontMatter(raw);
			if (!md) {
				configs.push({
					name: agent.sdkName ?? getSdkCustomAgentName(agent.uri),
					displayName: agent.name,
					description: customAgentDescription(agent.name),
					prompt: raw,
				});
			} else {
				const displayName = md.getStringValue('name')?.trim() || agent.name;
				const description = md.getStringValue('description');
				const tools = md.getStringArrayValue('tools');
				const skills = md.getStringArrayValue('skills');
				const hooks = includeHooks ? getCustomAgentHooks(md) : undefined;
				const reasoningEffort = md.getStringValue('reasoning-effort');
				let infer = md.getBooleanValue('infer');
				const disableModelInvocation = resolveAgentDisableModelInvocation(infer, md.getBooleanValue('disable-model-invocation'));
				if (infer === undefined && disableModelInvocation === true) {
					infer = false;
				}
				const prompt = md.body ?? raw;
				const scalarModel = md.getStringValue('model') || undefined;
				const models = md.getStringArrayValue('model') ?? undefined;
				const model = scalarModel ?? models?.find(model => availableModelIds?.has(model)) ?? models?.[0];
				configs.push({
					name: agent.sdkName ?? getSdkCustomAgentName(agent.uri),
					displayName,
					description: customAgentDescription(displayName, description),
					...(model ? { model } : {}),
					...(isCustomAgentReasoningEffort(reasoningEffort) ? { reasoningEffort } : {}),
					tools: tools && tools.length > 0 ? tools : null,
					...(skills !== undefined ? { skills } : {}),
					...(hooks ? { hooks } : {}),
					...(infer !== undefined ? { infer } : {}),
					...(disableModelInvocation ? { disableModelInvocation: true } : {}),
					prompt,
				});
			}
		} catch {
			// Skip agents whose file cannot be read
		}
	}
	return clientToolNames ? mapCopilotCustomAgentTools(configs, clientToolNames) : configs;
}

/** Projects authored tool references without rereading or mutating the parsed agent configurations. */
export function mapCopilotCustomAgentTools<T extends CustomAgentConfig>(agents: readonly T[], clientToolNames: ReadonlyMap<string, string>): T[] {
	return agents.map(agent => agent.tools ? {
		...agent,
		tools: agent.tools.map(tool => clientToolNames.get(tool) ?? tool),
	} : agent);
}

/** The agents contributed by a plugin. */
export interface IPluginAgentsForSdk {
	readonly agents: readonly ISdkCustomAgentResource[];
}

/**
 * Builds the SDK's `customAgents` config for a session.
 *
 * The SDK treats an explicit `customAgents` array, including an empty one, as
 * the complete agent catalog and does not merge agents discovered from
 * `pluginDirectories`. VS Code always contributes built-in agents explicitly,
 * so every enabled plugin agent must be projected here as well.
 */
export async function toSdkSessionCustomAgents(
	plugins: readonly IPluginAgentsForSdk[],
	fileService: IFileService,
	availableModelIds?: ReadonlySet<string>,
	clientToolNames?: ReadonlyMap<string, string>,
): Promise<ICopilotCustomAgentConfig[]> {
	return toSdkCustomAgents(plugins.flatMap(plugin => plugin.agents), fileService, availableModelIds, clientToolNames);
}

/**
 * Collects every child customization (agent, skill, rule, hook, MCP
 * server) produced by a parsed plugin, deduped by id. This is the single
 * source of truth for populating a container customization's `children`
 * array — every projector that produced an SDK config above derives its
 * matching protocol child from the same parsed primitive.
 */
export function toChildCustomizations(plugins: readonly IParsedPlugin[]): ChildCustomization[] {
	const byId = new Map<string, ChildCustomization>();
	const add = (c: ChildCustomization) => {
		if (!byId.has(c.id)) {
			byId.set(c.id, c);
		}
	};
	for (const plugin of plugins) {
		for (const a of plugin.agents) { add(a.customization); }
		for (const s of plugin.skills) { add(s.customization); }
		for (const r of plugin.instructions) { add(r.customization); }
		for (const h of plugin.hooks) { add(h.customization); }
		for (const m of plugin.mcpServers) { add(m.customization); }
	}
	return [...byId.values()];
}

// ---------------------------------------------------------------------------
// Skill directories
// ---------------------------------------------------------------------------

/**
 * Converts parsed plugin skills into the SDK's `skillDirectories` config.
 * The SDK expects directory paths; we extract the parent directory of each SKILL.md.
 */
export function toSdkSkillDirectories(skills: readonly INamedPluginResource[]): string[] {
	return toSdkResourceDirectories(skills);
}

/**
 * Converts parsed plugin instructions into the SDK's
 * `instructionDirectories` config.
 */
export function toSdkInstructionDirectories(instructions: readonly INamedPluginResource[]): string[] {
	return toSdkResourceDirectories(instructions);
}

function toSdkResourceDirectories(resources: readonly INamedPluginResource[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const resource of resources) {
		const dir = dirname(resource.uri.fsPath);
		if (!seen.has(dir)) {
			seen.add(dir);
			result.push(dir);
		}
	}
	return result;
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/**
 * Resolves the effective command for the current platform from a parsed hook command.
 */
function resolveEffectiveCommand(hook: IParsedHookCommand, os: OperatingSystem): string | undefined {
	if (os === OperatingSystem.Windows && hook.windows) {
		return hook.windows;
	} else if (os === OperatingSystem.Macintosh && hook.osx) {
		return hook.osx;
	} else if (os === OperatingSystem.Linux && hook.linux) {
		return hook.linux;
	}
	return hook.command;
}

interface IHookCommandResult {
	readonly code: number | null;
	readonly stdout: string;
	readonly stderr: string;
}

/**
 * Cursor always injects {@code CURSOR_PROJECT_DIR} (and Claude alias
 * {@code CLAUDE_PROJECT_DIR}) from the workspace root. Copilot hook stdin
 * carries that as {@code workingDirectory}; Cursor {@code workspaceOpen}
 * stdin carries it as {@code workspace_roots}.
 */
function cursorProjectDirEnvFromStdin(stdin?: string): Record<string, string> | undefined {
	if (!stdin?.trim()) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(stdin) as { workingDirectory?: unknown; workspace_roots?: unknown };
		const fromWorkingDirectory = typeof parsed.workingDirectory === 'string' && parsed.workingDirectory.trim() ? parsed.workingDirectory : undefined;
		const fromWorkspaceRoots = Array.isArray(parsed.workspace_roots) && typeof parsed.workspace_roots[0] === 'string' && parsed.workspace_roots[0].trim()
			? parsed.workspace_roots[0]
			: undefined;
		const dir = fromWorkingDirectory ?? fromWorkspaceRoots;
		if (dir) {
			return {
				CURSOR_PROJECT_DIR: dir,
				CLAUDE_PROJECT_DIR: dir,
			};
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

/**
 * Cursor injects {@code CURSOR_TRANSCRIPT_PATH} when a transcript file is available.
 * SessionHooks already carry that path as stdin {@code transcript_path}.
 */
function cursorTranscriptPathEnvFromStdin(stdin?: string): Record<string, string> | undefined {
	if (!stdin?.trim()) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(stdin) as { transcript_path?: unknown };
		if (typeof parsed.transcript_path === 'string' && parsed.transcript_path.trim()) {
			return { CURSOR_TRANSCRIPT_PATH: parsed.transcript_path };
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

/**
 * Cursor injects {@code CURSOR_USER_EMAIL} when the authenticated user email is available.
 * SessionHooks already carry that email as stdin {@code user_email}.
 */
function cursorUserEmailEnvFromStdin(stdin?: string): Record<string, string> | undefined {
	if (!stdin?.trim()) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(stdin) as { user_email?: unknown };
		if (typeof parsed.user_email === 'string' && parsed.user_email.trim()) {
			return { CURSOR_USER_EMAIL: parsed.user_email };
		}
	} catch {
		// Non-JSON stdin is fine.
	}
	return undefined;
}

/**
 * Cursor injects {@code CURSOR_CODE_REMOTE} as {@code "true"} in a remote workspace.
 */
function cursorCodeRemoteEnv(codeRemote?: boolean): Record<string, string> | undefined {
	return codeRemote ? { CURSOR_CODE_REMOTE: 'true' } : undefined;
}

/**
 * Cursor always injects {@code CURSOR_VERSION} for hook processes.
 * NexusIDE uses the product version string (Cursor-compatible env name).
 */
function cursorVersionEnv(): Record<string, string> | undefined {
	if (typeof product.version === 'string' && product.version.trim()) {
		return { CURSOR_VERSION: product.version };
	}
	return undefined;
}

/** Remote Agent Host client connections that mean the workspace is remote. */
export function isCursorRemoteConnectionKind(kind: string | undefined): boolean {
	return kind === 'ssh' || kind === 'wsl' || kind === 'dev_container' || kind === 'remote_extension_host' || kind === 'dev_tunnel';
}

/** Cursor {@code model_params} item: selected thinking, context, or effort. */
export interface ICursorModelParam {
	readonly id: string;
	readonly value: string;
}

function cursorModelParamValue(value: unknown): string | undefined {
	if (typeof value === 'string' && value.trim()) {
		return value;
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		return String(value);
	}
	if (typeof value === 'boolean') {
		return value ? 'true' : 'false';
	}
	return undefined;
}

/**
 * Maps Agent Host model picker config onto Cursor {@code model_params}.
 * Thinking/effort come from {@code thinkingLevel} or {@code reasoningEffort};
 * context comes from {@code contextSize} or {@code contextTier}.
 */
export function toCursorModelParams(model?: { readonly config?: Record<string, unknown> }): readonly ICursorModelParam[] | undefined {
	const config = model?.config;
	if (!config) {
		return undefined;
	}
	const params: ICursorModelParam[] = [];
	const effort = cursorModelParamValue(config.thinkingLevel) ?? cursorModelParamValue(config.reasoningEffort);
	if (effort) {
		params.push({ id: 'thinking', value: effort === 'none' || effort === 'off' ? 'false' : 'true' });
		params.push({ id: 'effort', value: effort });
	}
	const context = cursorModelParamValue(config.contextSize) ?? cursorModelParamValue(config.contextTier);
	if (context) {
		params.push({ id: 'context', value: context });
	}
	return params.length ? params : undefined;
}

function isCursorModelParams(value: unknown): value is readonly ICursorModelParam[] {
	return Array.isArray(value) && value.every(item => item && typeof item === 'object' && typeof (item as ICursorModelParam).id === 'string' && typeof (item as ICursorModelParam).value === 'string');
}

/**
 * Cursor common hook stdin fields that Agent Host can populate today.
 * {@code user_email} is the GitHub account email when the host resolved one, otherwise {@code null}.
 * {@code model_id} uses the current session model id; NexusIDE has no separate legacy slug.
 */
function withCursorCommonHookStdin(input: unknown, hookEventName: string, model?: string, generationId?: string, transcriptPath?: string, modelId?: string, modelParams?: readonly ICursorModelParam[], userEmail?: string, workspaceRoots?: readonly string[]): unknown {
	if (!input || typeof input !== 'object' || Array.isArray(input)) {
		return input;
	}
	const base = input as Record<string, unknown>;
	const sessionId = typeof base.sessionId === 'string' ? base.sessionId
		: typeof base.session_id === 'string' ? base.session_id
			: undefined;
	const workingDirectory = typeof base.workingDirectory === 'string' ? base.workingDirectory : undefined;
	const resolvedWorkspaceRoots = Array.isArray(base.workspace_roots) ? base.workspace_roots
		: workspaceRoots?.length ? workspaceRoots
			: workingDirectory ? [workingDirectory]
				: undefined;
	const resolvedModel = typeof base.model === 'string' && base.model.trim() ? base.model : model;
	const resolvedModelId = typeof base.model_id === 'string' && base.model_id.trim() ? base.model_id : (modelId ?? resolvedModel);
	const resolvedModelParams = isCursorModelParams(base.model_params) ? base.model_params : modelParams;
	const resolvedGenerationId = typeof base.generation_id === 'string' && base.generation_id.trim() ? base.generation_id : generationId;
	const resolvedTranscriptPath = typeof base.transcript_path === 'string' && base.transcript_path.trim() ? base.transcript_path : transcriptPath;
	const resolvedUserEmail = typeof base.user_email === 'string' && base.user_email.trim() ? base.user_email
		: (typeof userEmail === 'string' && userEmail.trim() ? userEmail : null);
	return {
		...base,
		...(sessionId ? { conversation_id: typeof base.conversation_id === 'string' ? base.conversation_id : sessionId } : {}),
		...(resolvedGenerationId ? { generation_id: resolvedGenerationId } : {}),
		hook_event_name: hookEventName,
		...(typeof product.version === 'string' && product.version.trim() ? { cursor_version: product.version } : {}),
		...(resolvedWorkspaceRoots?.length ? { workspace_roots: resolvedWorkspaceRoots } : {}),
		...(resolvedModel ? { model: resolvedModel } : {}),
		...(resolvedModelId ? { model_id: resolvedModelId } : {}),
		...(resolvedModelParams?.length ? { model_params: resolvedModelParams } : {}),
		...(resolvedTranscriptPath ? { transcript_path: resolvedTranscriptPath } : {}),
		user_email: resolvedUserEmail,
	};
}

/**
 * Executes a hook command as a shell process and returns exit code + streams.
 * Rejects only on spawn/OS errors (not on non-zero exit).
 */
function executeHookCommandResult(
	hook: IParsedHookCommand,
	stdin?: string,
	sessionEnv?: Readonly<Record<string, string>>,
	codeRemote?: boolean,
): Promise<IHookCommandResult> {
	const command = resolveEffectiveCommand(hook, OS);
	if (!command) {
		return Promise.resolve({ code: 0, stdout: '', stderr: '' });
	}

	const timeout = (hook.timeout ?? 30) * 1000;
	const cwd = hook.cwd?.fsPath;

	return new Promise<IHookCommandResult>((resolve, reject) => {
		const isWindows = OS === OperatingSystem.Windows;
		const shell = isWindows ? 'cmd.exe' : '/bin/sh';
		const shellArgs = isWindows ? ['/c', command] : ['-c', command];

		const child = spawn(shell, shellArgs, {
			cwd,
			// Cursor project dir → transcript path → user email → remote flag → sessionStart env → CURSOR_VERSION → per-command env (last wins).
			env: { ...process.env, ...cursorProjectDirEnvFromStdin(stdin), ...cursorTranscriptPathEnvFromStdin(stdin), ...cursorUserEmailEnvFromStdin(stdin), ...cursorCodeRemoteEnv(codeRemote), ...sessionEnv, ...cursorVersionEnv(), ...hook.env },
			stdio: ['pipe', 'pipe', 'pipe'],
			timeout,
		});

		let stdout = '';
		let stderr = '';

		child.stdout.on('data', (data: Buffer) => { stdout += data.toString(); });
		child.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });

		// Hooks may exit without reading their input, failing the write with
		// EPIPE (EOF on Windows). The exit code decides the outcome, so don't
		// surface it as an unhandled stream error.
		child.stdin.on('error', () => { });
		if (stdin) {
			child.stdin.write(stdin);
			child.stdin.end();
		} else {
			child.stdin.end();
		}

		child.on('error', reject);
		child.on('close', (code) => {
			resolve({ code, stdout, stderr });
		});
	});
}

/**
 * Executes a hook command as a shell process. Returns the stdout on success,
 * or throws on non-zero exit code or timeout.
 */
async function executeHookCommand(
	hook: IParsedHookCommand,
	stdin?: string,
	sessionEnv?: Readonly<Record<string, string>>,
	codeRemote?: boolean,
): Promise<string> {
	const result = await executeHookCommandResult(hook, stdin, sessionEnv, codeRemote);
	if (result.code === 0) {
		return result.stdout;
	}
	throw new Error(`Hook command exited with code ${result.code}: ${result.stderr || result.stdout}`);
}

/**
 * Cursor {@code beforeSubmitPrompt} / Copilot {@code UserPromptSubmit}: map
 * `{ continue: false, user_message }` (or exit code 2) onto SDK
 * {@code decision: "block"}. Fail-open on other failures.
 */
async function runBeforeSubmitPromptCommands(
	commands: readonly IParsedHookCommand[],
	input: UserPromptSubmittedHookInput,
	sessionEnv?: Readonly<Record<string, string>>,
	model?: string,
	generationId?: string,
	transcriptPath?: string,
	modelId?: string,
	modelParams?: readonly ICursorModelParam[],
	userEmail?: string,
	codeRemote?: boolean,
	workspaceRoots?: readonly string[],
): Promise<{ readonly decision: 'block'; readonly reason?: string } | undefined> {
	// Cursor stdin shape; keep SDK fields for native Copilot hooks.
	const stdin = JSON.stringify(withCursorCommonHookStdin({ ...input, attachments: [] }, 'beforeSubmitPrompt', model, generationId, transcriptPath, modelId, modelParams, userEmail, workspaceRoots));
	for (const cmd of commands) {
		try {
			const result = await executeHookCommandResult(cmd, stdin, sessionEnv, codeRemote);
			if (result.code === 2) {
				const reason = result.stdout.trim() || result.stderr.trim();
				return { decision: 'block', ...(reason ? { reason } : {}) };
			}
			if (result.code !== 0) {
				continue;
			}
			if (!result.stdout.trim()) {
				continue;
			}
			try {
				const parsed = JSON.parse(result.stdout) as { continue?: unknown; user_message?: unknown };
				if (parsed && typeof parsed === 'object' && parsed.continue === false) {
					return {
						decision: 'block',
						...(typeof parsed.user_message === 'string' ? { reason: parsed.user_message } : {}),
					};
				}
			} catch {
				// Non-JSON stdout is fine — do not block.
			}
		} catch {
			// Spawn failures are non-fatal.
		}
	}
	return undefined;
}

const CURSOR_PERMISSION_VALUES = new Set(['allow', 'deny', 'ask']);

function cursorMalformedPermissionDeny(reason: string): { readonly permissionDecision: 'deny'; readonly permissionDecisionReason: string } {
	return { permissionDecision: 'deny', permissionDecisionReason: reason };
}

/**
 * Cursor permission hooks block on invalid JSON or a response that does not
 * match the hook schema, even when {@link IParsedHookCommand.failClosed} is false.
 * `{}` remains a no-opinion allow. Crash/timeout still fail open unless failClosed.
 */
function cursorMalformedPermissionResponse(parsed: unknown): string | undefined {
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		return 'Hook returned a non-object JSON response';
	}
	const output = parsed as { permission?: unknown; permissionDecision?: unknown };
	if (output.permission !== undefined && (typeof output.permission !== 'string' || !CURSOR_PERMISSION_VALUES.has(output.permission))) {
		return 'Hook returned an invalid permission value';
	}
	if (output.permissionDecision !== undefined && (typeof output.permissionDecision !== 'string' || !CURSOR_PERMISSION_VALUES.has(output.permissionDecision))) {
		return 'Hook returned an invalid permissionDecision value';
	}
	return undefined;
}

/**
 * Runs a list of hook commands sequentially, passing `input` as JSON stdin.
 * Returns the parsed output of the first command that emits a valid JSON object,
 * or `undefined` if no command produces parseable JSON output.
 * Command failures are swallowed — hooks are non-fatal — unless
 * {@link IParsedHookCommand.failClosed} is set (Cursor gate hooks).
 * Cursor permission hooks also deny malformed JSON and invalid permission values.
 */
async function runHookCommands(
	commands: readonly IParsedHookCommand[] | undefined,
	input: unknown,
	sessionEnv?: Readonly<Record<string, string>>,
	hookEventName?: string,
	model?: string,
	generationId?: string,
	transcriptPath?: string,
	modelId?: string,
	modelParams?: readonly ICursorModelParam[],
	userEmail?: string,
	codeRemote?: boolean,
	workspaceRoots?: readonly string[],
	denyMalformedPermissionResponse?: boolean,
): Promise<object | undefined> {
	if (!commands) {
		return undefined;
	}
	const stdin = JSON.stringify(hookEventName ? withCursorCommonHookStdin(input, hookEventName, model, generationId, transcriptPath, modelId, modelParams, userEmail, workspaceRoots) : input);
	for (const cmd of commands) {
		try {
			const result = denyMalformedPermissionResponse
				? await executeHookCommandResult(cmd, stdin, sessionEnv, codeRemote)
				: undefined;
			if (result && result.code === 2) {
				const reason = result.stdout.trim() || result.stderr.trim() || 'Hook exited with code 2';
				return cursorMalformedPermissionDeny(reason);
			}
			if (result && result.code !== 0) {
				if (cmd.failClosed) {
					const reason = result.stderr.trim() || result.stdout.trim() || `Hook command exited with code ${result.code}`;
					return {
						permissionDecision: 'deny',
						permissionDecisionReason: reason,
					};
				}
				continue;
			}
			const output = result ? result.stdout : await executeHookCommand(cmd, stdin, sessionEnv, codeRemote);
			if (output.trim()) {
				try {
					const parsed = JSON.parse(output);
					if (denyMalformedPermissionResponse) {
						const malformed = cursorMalformedPermissionResponse(parsed);
						if (malformed) {
							return cursorMalformedPermissionDeny(malformed);
						}
						return parsed;
					}
					if (parsed && typeof parsed === 'object') {
						return parsed;
					}
					if (cmd.failClosed) {
						return {
							permissionDecision: 'deny',
							permissionDecisionReason: 'Hook returned non-object JSON (failClosed)',
						};
					}
				} catch {
					if (denyMalformedPermissionResponse) {
						return cursorMalformedPermissionDeny('Hook returned invalid JSON');
					}
					if (cmd.failClosed) {
						return {
							permissionDecision: 'deny',
							permissionDecisionReason: 'Hook returned invalid JSON (failClosed)',
						};
					}
					// Non-JSON output is fine — no modification
				}
			}
		} catch (error) {
			if (cmd.failClosed) {
				const reason = error instanceof Error && error.message.trim()
					? error.message.trim()
					: 'Hook failed (failClosed)';
				return {
					permissionDecision: 'deny',
					permissionDecisionReason: reason,
				};
			}
			// Hook failures are non-fatal
		}
	}
	return undefined;
}

/**
 * Cursor hook stdout / parsed object → Copilot {@code additionalContext}.
 * Accepts Cursor {@code additional_context} or Copilot {@code additionalContext}.
 */
function cursorHookAdditionalContext(source: string | object | undefined): string | undefined {
	if (source === undefined) {
		return undefined;
	}
	let parsed: { additional_context?: unknown; additionalContext?: unknown };
	if (typeof source === 'string') {
		if (!source.trim()) {
			return undefined;
		}
		try {
			parsed = JSON.parse(source) as typeof parsed;
		} catch {
			// Non-JSON observational output is fine.
			return undefined;
		}
	} else {
		parsed = source as typeof parsed;
	}
	if (typeof parsed.additional_context === 'string' && parsed.additional_context.trim()) {
		return parsed.additional_context;
	}
	if (typeof parsed.additionalContext === 'string' && parsed.additionalContext.trim()) {
		return parsed.additionalContext;
	}
	return undefined;
}

/**
 * Cursor {@code sessionStart} stdout → Copilot {@code additionalContext}.
 */
function cursorSessionStartAdditionalContext(stdout: string): string | undefined {
	return cursorHookAdditionalContext(stdout);
}

/**
 * Copilot session-end reason → Cursor {@code sessionEnd.reason}.
 */
function cursorSessionEndReason(reason: SessionEndHookInput['reason']): string {
	switch (reason) {
		case 'complete':
			return 'completed';
		case 'abort':
		case 'timeout':
			return 'aborted';
		case 'user_exit':
			return 'user_close';
		case 'error':
			return 'error';
		default:
			return reason;
	}
}

/**
 * Maps Agent Host launch mode onto Cursor {@code sessionStart.composer_mode}.
 * Ask is the builtin {@code vscode-ask} agent; Plan uses session mode {@code plan}.
 */
export function toCursorComposerMode(agentName: string | undefined, sessionMode: string | undefined): 'ask' | 'plan' | 'agent' {
	if (agentName === 'vscode-ask') {
		return 'ask';
	}
	if (sessionMode === 'plan') {
		return 'plan';
	}
	return 'agent';
}

/**
 * Copilot {@link SessionStartHookInput} → Cursor {@code sessionStart} stdin fields.
 */
function cursorSessionStartInput(input: SessionStartHookInput, composerMode?: string): object {
	return {
		...input,
		session_id: input.sessionId,
		is_background_agent: false,
		...(composerMode ? { composer_mode: composerMode } : {}),
	};
}

/**
 * Cursor {@code workspaceOpen} is an app-lifecycle hook. Stdin carries only
 * {@code hook_event_name}, {@code cursor_version}, {@code workspace_roots},
 * and {@code user_email}.
 */
function cursorWorkspaceOpenInput(workspaceRoots: readonly string[], userEmail?: string): object {
	return {
		hook_event_name: 'workspaceOpen',
		...(typeof product.version === 'string' && product.version.trim() ? { cursor_version: product.version } : {}),
		workspace_roots: workspaceRoots,
		user_email: typeof userEmail === 'string' && userEmail.trim() ? userEmail : null,
	};
}

/**
 * Copilot {@link SessionEndHookInput} → Cursor {@code sessionEnd} stdin fields.
 */
function cursorSessionEndInput(input: SessionEndHookInput, sessionStartMs: number | undefined): object {
	const endMs = input.timestamp instanceof Date ? input.timestamp.getTime() : Date.now();
	return {
		...input,
		session_id: input.sessionId,
		reason: cursorSessionEndReason(input.reason),
		...(sessionStartMs !== undefined ? { duration_ms: Math.max(0, endMs - sessionStartMs) } : {}),
		is_background_agent: false,
		final_status: input.finalMessage ?? input.reason,
		...(input.error ? { error_message: input.error } : {}),
	};
}

/**
 * Cursor {@code sessionStart} stdout {@code env} → string map for later hooks.
 * Only string values are kept (Cursor documents string→string env).
 */
function cursorSessionStartEnv(stdout: string): Record<string, string> | undefined {
	if (!stdout.trim()) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(stdout) as { env?: unknown };
		if (!parsed.env || typeof parsed.env !== 'object' || Array.isArray(parsed.env)) {
			return undefined;
		}
		const env: Record<string, string> = {};
		for (const [key, value] of Object.entries(parsed.env as Record<string, unknown>)) {
			if (typeof value === 'string') {
				env[key] = value;
			}
		}
		return Object.keys(env).length ? env : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Cursor gate hooks (`beforeShellExecution` / `beforeMCPExecution`) →
 * Copilot PreToolUse {@code permissionDecision}. Maps Cursor
 * `{ permission: "deny"|"ask" }` (and native permissionDecision).
 * {@code ask} is treated as deny (no shell/MCP ask surface on this path).
 *
 * {@link SessionHooks.onPreMcpToolCall} cannot deny (output is meta-only), so
 * beforeMCP denials are applied via PreToolUse after correlating the tool call.
 */
function cursorGatePermissionResult(output: object | undefined): PreToolUseHookOutput | undefined {
	if (!output || typeof output !== 'object') {
		return undefined;
	}
	const parsed = output as {
		permission?: unknown;
		user_message?: unknown;
		permissionDecision?: unknown;
		permissionDecisionReason?: unknown;
		agent_message?: unknown;
	};
	if (parsed.permissionDecision === 'deny' || parsed.permissionDecision === 'ask') {
		return {
			permissionDecision: 'deny',
			...(typeof parsed.permissionDecisionReason === 'string' ? { permissionDecisionReason: parsed.permissionDecisionReason } : {}),
		};
	}
	if (parsed.permission === 'deny' || parsed.permission === 'ask') {
		const reason = typeof parsed.user_message === 'string' ? parsed.user_message
			: typeof parsed.agent_message === 'string' ? parsed.agent_message
				: undefined;
		return {
			permissionDecision: 'deny',
			...(reason ? { permissionDecisionReason: reason } : {}),
		};
	}
	return undefined;
}

/**
 * Cursor {@code beforeReadFile} → Copilot PreToolUse permissionDecision.
 * Preserves {@code ask} (unlike shell/MCP gates). Maps Cursor
 * `{ permission: "deny"|"ask" }` and honors {@link IParsedHookCommand.failClosed}
 * denials from {@link runHookCommands}.
 */
function cursorReadFilePermissionResult(output: object | undefined): PreToolUseHookOutput | undefined {
	if (!output || typeof output !== 'object') {
		return undefined;
	}
	const parsed = output as {
		permission?: unknown;
		user_message?: unknown;
		permissionDecision?: unknown;
		permissionDecisionReason?: unknown;
		agent_message?: unknown;
	};
	if (parsed.permissionDecision === 'deny' || parsed.permissionDecision === 'ask') {
		return {
			permissionDecision: parsed.permissionDecision,
			...(typeof parsed.permissionDecisionReason === 'string' ? { permissionDecisionReason: parsed.permissionDecisionReason } : {}),
		};
	}
	if (parsed.permission === 'deny' || parsed.permission === 'ask') {
		const reason = typeof parsed.user_message === 'string' ? parsed.user_message
			: typeof parsed.agent_message === 'string' ? parsed.agent_message
				: undefined;
		return {
			permissionDecision: parsed.permission,
			...(reason ? { permissionDecisionReason: reason } : {}),
		};
	}
	return undefined;
}

/**
 * Mapping from canonical hook type identifiers to SDK SessionHooks handler keys.
 */
const HOOK_TYPE_TO_SDK_KEY: Record<string, keyof SessionHooks> = {
	'PreToolUse': 'onPreToolUse',
	'PostToolUse': 'onPostToolUse',
	'UserPromptSubmit': 'onUserPromptSubmitted',
	'UserPromptTransformed': 'onUserPromptTransformed',
	'SessionStart': 'onSessionStart',
	'SessionEnd': 'onSessionEnd',
	'ErrorOccurred': 'onErrorOccurred',
};

/**
 * Cursor `beforeShellExecution` / `afterShellExecution` fire only for shell
 * command tools (not read/stop/list helpers). Copilot has no dedicated shell
 * hook; these are filtered onto {@link SessionHooks.onPreToolUse} /
 * {@link SessionHooks.onPostToolUse}.
 */
const SHELL_EXECUTION_TOOL_NAMES = new Set([
	'bash',
	'powershell',
	'local_shell',
]);

function isShellExecutionTool(toolName: string): boolean {
	return SHELL_EXECUTION_TOOL_NAMES.has(toolName);
}

/** Shell command string from Copilot shell tool args (Cursor before/afterShell matcher). */
function shellCommandFromToolArgs(toolArgs: unknown): string | undefined {
	if (!toolArgs || typeof toolArgs !== 'object') {
		return undefined;
	}
	const command = (toolArgs as { command?: unknown }).command;
	return typeof command === 'string' ? command : undefined;
}

/**
 * Cursor/Claude {@code matcher}: empty/undefined matches everything; otherwise
 * treat as a RegExp (invalid patterns fail open — run the hook).
 */
function hookMatcherMatches(matcher: string | undefined, candidate: string | undefined): boolean {
	if (!matcher) {
		return true;
	}
	if (candidate === undefined) {
		return false;
	}
	try {
		return new RegExp(matcher).test(candidate);
	} catch {
		return true;
	}
}

function filterHooksByMatcher(
	commands: readonly IParsedHookCommand[],
	candidate: string | undefined,
): readonly IParsedHookCommand[] {
	return commands.filter(cmd => hookMatcherMatches(cmd.matcher, candidate));
}

/**
 * Cursor pre/postToolUse matcher labels for a Copilot tool name
 * ({@code Shell}/{@code Read}/{@code Write}/{@code Task}/… plus Claude {@code Bash}).
 */
function cursorToolMatcherLabels(toolName: string): readonly string[] {
	const labels = new Set<string>([toolName, `MCP:${toolName}`]);
	if (isShellExecutionTool(toolName)) {
		labels.add('Shell');
		labels.add('Bash');
	}
	if (isFileReadTool(toolName)) {
		labels.add('Read');
	}
	if (isFileEditTool(toolName)) {
		labels.add('Write');
	}
	if (isSubagentStartTool(toolName)) {
		labels.add('Task');
	}
	if (toolName === 'grep' || toolName === 'search' || toolName === 'semantic_search') {
		labels.add('Grep');
	}
	if (toolName === 'delete' || toolName === 'remove') {
		labels.add('Delete');
	}
	return [...labels];
}

function filterHooksByToolMatcher(
	commands: readonly IParsedHookCommand[] | undefined,
	toolName: string,
): readonly IParsedHookCommand[] | undefined {
	if (!commands?.length) {
		return commands;
	}
	const labels = cursorToolMatcherLabels(toolName);
	return commands.filter(cmd => {
		if (!cmd.matcher) {
			return true;
		}
		return labels.some(label => hookMatcherMatches(cmd.matcher, label));
	});
}

/** Cursor `beforeReadFile` — Copilot file-view tools. */
const FILE_READ_TOOL_NAMES = new Set([
	'view',
]);

function isFileReadTool(toolName: string): boolean {
	return FILE_READ_TOOL_NAMES.has(toolName);
}

/** Cursor `afterFileEdit` — Copilot file-write tools. */
const FILE_EDIT_TOOL_NAMES = new Set([
	'edit',
	'create',
	'apply_patch',
]);

function isFileEditTool(toolName: string): boolean {
	return FILE_EDIT_TOOL_NAMES.has(toolName);
}

/** Cursor `subagentStart` — Copilot tools that spawn a child agent. */
const SUBAGENT_START_TOOL_NAMES = new Set([
	'task',
	'execution_subagent',
]);

function isSubagentStartTool(toolName: string): boolean {
	return SUBAGENT_START_TOOL_NAMES.has(toolName);
}

/**
 * Cursor {@code subagent_type} from a Task / execution_subagent PreToolUse call
 * (also the value {@code subagentStart}/{@code subagentStop} matchers compare against).
 */
function cursorSubagentTypeFromPreTool(input: PreToolUseHookInput): string {
	const args = (input.toolArgs && typeof input.toolArgs === 'object' && !Array.isArray(input.toolArgs))
		? input.toolArgs as Record<string, unknown>
		: {};
	if (typeof args.subagent_type === 'string') {
		return args.subagent_type;
	}
	if (typeof args.agent_type === 'string') {
		return args.agent_type;
	}
	if (typeof args.agent === 'string') {
		return args.agent;
	}
	return input.toolName;
}

function cursorSubagentStartInput(input: PreToolUseHookInput): Record<string, unknown> {
	const args = (input.toolArgs && typeof input.toolArgs === 'object' && !Array.isArray(input.toolArgs))
		? input.toolArgs as Record<string, unknown>
		: {};
	const task = typeof args.description === 'string' ? args.description
		: typeof args.prompt === 'string' ? args.prompt
			: typeof args.task === 'string' ? args.task
				: '';
	return {
		...input,
		subagent_type: cursorSubagentTypeFromPreTool(input),
		task,
		tool_call_id: input.toolCallId,
	};
}

/**
 * Cursor subagentStart → Copilot PreToolUse permissionDecision.
 * {@code ask} is treated as deny (Cursor docs).
 */
function subagentStartPermissionResult(output: object | undefined): PreToolUseHookOutput | undefined {
	if (!output || typeof output !== 'object') {
		return undefined;
	}
	const parsed = output as { permission?: unknown; user_message?: unknown; permissionDecision?: unknown; permissionDecisionReason?: unknown };
	if (parsed.permissionDecision === 'deny' || parsed.permissionDecision === 'ask') {
		return {
			permissionDecision: 'deny',
			...(typeof parsed.permissionDecisionReason === 'string' ? { permissionDecisionReason: parsed.permissionDecisionReason } : {}),
		};
	}
	if (parsed.permission === 'deny' || parsed.permission === 'ask') {
		return {
			permissionDecision: 'deny',
			...(typeof parsed.user_message === 'string' ? { permissionDecisionReason: parsed.user_message } : {}),
		};
	}
	return undefined;
}

/**
 * Combines VS Code's own post-tool-use output with a plugin hook's, the way the
 * runtime combines successive hooks: result changes merge, with the plugin's
 * applied last, and both hooks' added context is kept.
 */
function combinePostToolUseOutputs(host: PostToolUseHookResult | undefined, plugin: object | undefined): object | undefined {
	if (!host || !plugin) {
		return host ?? plugin;
	}
	const pluginOutput: Partial<PostToolUseHookResult> = plugin;
	const additionalContext = [host.additionalContext, pluginOutput.additionalContext].filter(context => typeof context === 'string' && context.trim()).join('\n\n');
	return {
		...host,
		...plugin,
		...(host.modifiedResult || pluginOutput.modifiedResult ? { modifiedResult: { ...host.modifiedResult, ...pluginOutput.modifiedResult } } : {}),
		...(additionalContext ? { additionalContext } : {}),
	};
}

/**
 * Converts parsed plugin hooks into SDK {@link SessionHooks} handler functions.
 *
 * Each handler executes the hook's shell commands sequentially when invoked.
 * Cursor {@code BeforeShellExecution}/{@code AfterShellExecution} groups are
 * filtered onto PreToolUse/PostToolUse for shell tools;
 * {@code BeforeReadFile}/{@code AfterFileEdit} for view/edit tools;
 * {@code BeforeMCPExecution} maps to {@link SessionHooks.onPreMcpToolCall};
 * {@code AfterMCPExecution} runs on {@link SessionHooks.onPostToolUse} for tool
 * calls previously seen in {@code onPreMcpToolCall};
 * {@code AfterAgentResponse} and Cursor/Copilot {@code Stop} map to
 * {@link SessionHooks.onAgentStop} ({@code followup_message} → {@code decision: "block"});
 * {@code SubagentStop} maps to {@link SessionHooks.onSubagentStop} the same way;
 * {@code SubagentStart} deny maps onto PreToolUse for {@code task}/{@code execution_subagent}
 * (SDK {@code onSubagentStart} cannot deny);
 * {@code WorkspaceOpen} runs once at the start of {@link SessionHooks.onSessionStart};
 * Cursor {@code postToolUseFailure} (ErrorOccurred + originalId) fires on
 * {@link SessionHooks.onPostToolUseFailure} with Cursor stdin + {@code additional_context}.
 * Other hook types that don't map to SDK handler keys are silently ignored.
 *
 * The optional `editTrackingHooks` parameter provides internal callbacks from
 * {@link CopilotAgentSession}, such as edit tracking, that are merged with plugin
 * hooks. Its post-tool-use output comes first, and plugin hooks see the result it
 * changed.
 */
export function toSdkHooks(
	hookGroups: readonly IParsedHookGroup[],
	editTrackingHooks?: {
		readonly onPreToolUse: (input: PreToolUseHookInput) => Promise<PreToolUseHookOutput>;
		readonly onPostToolUse: (input: PostToolUseHookInput) => Promise<PostToolUseHookOutput>;
		readonly onPostToolUseFailure?: (input: PostToolUseFailureHookInput) => PostToolUseFailureHookOutput | undefined;
		readonly onUserPromptSubmitted?: () => { readonly additionalContext: string } | undefined;
	},
	options?: {
		readonly composerMode?: string;
		readonly model?: string | (() => string | undefined);
		readonly generationId?: string | (() => string | undefined);
		readonly transcriptPath?: string;
		readonly modelId?: string | (() => string | undefined);
		readonly modelParams?: readonly ICursorModelParam[] | (() => readonly ICursorModelParam[] | undefined);
		readonly responseText?: string | (() => string | undefined);
		readonly userEmail?: string | (() => string | undefined);
		readonly codeRemote?: boolean | (() => boolean | undefined);
		/** Cursor {@code workspace_roots}: primary folder first, then additional roots. */
		readonly workspaceRoots?: readonly string[] | (() => readonly string[] | undefined);
	},
): SessionHooks {
	const currentModel = (): string | undefined => typeof options?.model === 'function' ? options.model() : options?.model;
	const currentModelId = (): string | undefined => typeof options?.modelId === 'function' ? options.modelId() : (options?.modelId ?? currentModel());
	const currentModelParams = (): readonly ICursorModelParam[] | undefined => typeof options?.modelParams === 'function' ? options.modelParams() : options?.modelParams;
	const currentResponseText = (): string => {
		const value = typeof options?.responseText === 'function' ? options.responseText() : options?.responseText;
		return typeof value === 'string' ? value : '';
	};
	const currentGenerationId = (): string | undefined => typeof options?.generationId === 'function' ? options.generationId() : options?.generationId;
	const currentUserEmail = (): string | undefined => {
		const value = typeof options?.userEmail === 'function' ? options.userEmail() : options?.userEmail;
		return typeof value === 'string' && value.trim() ? value : undefined;
	};
	const currentCodeRemote = (): boolean => {
		const value = typeof options?.codeRemote === 'function' ? options.codeRemote() : options?.codeRemote;
		return value === true;
	};
	const currentWorkspaceRoots = (): readonly string[] | undefined => {
		const value = typeof options?.workspaceRoots === 'function' ? options.workspaceRoots() : options?.workspaceRoots;
		const roots = (value ?? []).map(root => root.trim()).filter(Boolean);
		return roots.length ? roots : undefined;
	};
	const transcriptPath = options?.transcriptPath;
	// Group all commands by SDK handler key
	const commandsByKey = new Map<keyof SessionHooks, IParsedHookCommand[]>();
	const beforeShellCommands: IParsedHookCommand[] = [];
	const afterShellCommands: IParsedHookCommand[] = [];
	const beforeMcpCommands: IParsedHookCommand[] = [];
	const afterMcpCommands: IParsedHookCommand[] = [];
	const beforeReadFileCommands: IParsedHookCommand[] = [];
	const afterFileEditCommands: IParsedHookCommand[] = [];
	const afterAgentResponseCommands: IParsedHookCommand[] = [];
	const stopCommands: IParsedHookCommand[] = [];
	const cursorStopCommands: IParsedHookCommand[] = [];
	const cursorSubagentStopCommands: IParsedHookCommand[] = [];
	const subagentStopCommands: IParsedHookCommand[] = [];
	const subagentStartCommands: IParsedHookCommand[] = [];
	const workspaceOpenCommands: IParsedHookCommand[] = [];
	const postToolFailureCommands: IParsedHookCommand[] = [];
	for (const group of hookGroups) {
		// Cursor postToolUseFailure is scanned as ErrorOccurred; fire on
		// onPostToolUseFailure instead of the generic onErrorOccurred path.
		if (group.type === 'ErrorOccurred' && group.originalId === 'postToolUseFailure') {
			postToolFailureCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'BeforeShellExecution') {
			beforeShellCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'AfterShellExecution') {
			afterShellCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'BeforeMCPExecution') {
			beforeMcpCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'AfterMCPExecution') {
			afterMcpCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'BeforeReadFile') {
			beforeReadFileCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'AfterFileEdit') {
			afterFileEditCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'AfterAgentResponse') {
			afterAgentResponseCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'Stop') {
			if (group.originalId === 'stop') {
				cursorStopCommands.push(...group.commands);
			} else {
				stopCommands.push(...group.commands);
			}
			continue;
		}
		if (group.type === 'SubagentStop') {
			if (group.originalId === 'subagentStop') {
				cursorSubagentStopCommands.push(...group.commands);
			} else {
				subagentStopCommands.push(...group.commands);
			}
			continue;
		}
		if (group.type === 'SubagentStart') {
			subagentStartCommands.push(...group.commands);
			continue;
		}
		if (group.type === 'WorkspaceOpen') {
			workspaceOpenCommands.push(...group.commands);
			continue;
		}
		const sdkKey = HOOK_TYPE_TO_SDK_KEY[group.type];
		if (!sdkKey) {
			continue;
		}
		const existing = commandsByKey.get(sdkKey) ?? [];
		existing.push(...group.commands);
		commandsByKey.set(sdkKey, existing);
	}

	const hooks: SessionHooks = {};
	// Cursor sessionStart `env` — merged into every later hook process for this SessionHooks instance.
	const sessionEnv: Record<string, string> = {};
	/** Wall-clock start for Cursor sessionEnd {@code duration_ms}. */
	let sessionStartMs: number | undefined;
	/** Cursor stop auto follow-up count for this SessionHooks instance. */
	let stopFollowupCount = 0;
	/** Cursor subagentStop auto follow-up count for this SessionHooks instance. */
	let subagentStopFollowupCount = 0;
	const runSessionHookCommands = (
		commands: readonly IParsedHookCommand[] | undefined,
		input: unknown,
		hookEventName: string,
		denyMalformedPermissionResponse?: boolean,
	) => runHookCommands(commands, input, sessionEnv, hookEventName, currentModel(), currentGenerationId(), transcriptPath, currentModelId(), currentModelParams(), currentUserEmail(), currentCodeRemote(), currentWorkspaceRoots(), denyMalformedPermissionResponse);
	const executeSessionHookCommand = (
		hook: IParsedHookCommand,
		stdin?: string,
	) => executeHookCommand(hook, stdin, sessionEnv, currentCodeRemote());
	const runSessionBeforeSubmitPromptCommands = (
		commands: readonly IParsedHookCommand[],
		input: UserPromptSubmittedHookInput,
	) => runBeforeSubmitPromptCommands(commands, input, sessionEnv, currentModel(), currentGenerationId(), transcriptPath, currentModelId(), currentModelParams(), currentUserEmail(), currentCodeRemote(), currentWorkspaceRoots());

	// Cursor afterMCPExecution: remember MCP calls from onPreMcpToolCall, then fire on PostToolUse.
	const pendingMcpToolCallIds = new Set<string>();
	const pendingMcpToolNames = new Map<string, number>();
	const rememberMcpToolCall = (input: PreMcpToolCallHookInput) => {
		if (input.toolCallId) {
			pendingMcpToolCallIds.add(input.toolCallId);
			return;
		}
		pendingMcpToolNames.set(input.toolName, (pendingMcpToolNames.get(input.toolName) ?? 0) + 1);
	};
	const takePendingMcpToolCall = (input: { toolCallId?: string; toolName: string }): boolean => {
		if (input.toolCallId && pendingMcpToolCallIds.delete(input.toolCallId)) {
			return true;
		}
		const outstanding = pendingMcpToolNames.get(input.toolName) ?? 0;
		if (outstanding <= 0) {
			return false;
		}
		if (outstanding === 1) {
			pendingMcpToolNames.delete(input.toolName);
		} else {
			pendingMcpToolNames.set(input.toolName, outstanding - 1);
		}
		return true;
	};

	/**
	 * beforeMCP gate cache: SDK PreMcp output cannot deny, so denials are
	 * applied on PreToolUse. Evaluated once in onPreMcpToolCall; PreToolUse
	 * consumes the cached verdict (and metaToUse is taken from the same run).
	 */
	type McpGateRecord = {
		readonly denied?: PreToolUseHookOutput;
		readonly output?: object;
	};
	const mcpGateByCallId = new Map<string, McpGateRecord>();
	const mcpGateByName = new Map<string, McpGateRecord[]>();
	const mcpGateKey = (input: { toolCallId?: string; toolName: string }): { kind: 'id'; id: string } | { kind: 'name'; name: string } =>
		input.toolCallId ? { kind: 'id', id: input.toolCallId } : { kind: 'name', name: input.toolName };
	const writeMcpGate = (input: { toolCallId?: string; toolName: string }, record: McpGateRecord): void => {
		const key = mcpGateKey(input);
		if (key.kind === 'id') {
			mcpGateByCallId.set(key.id, record);
			return;
		}
		const queue = mcpGateByName.get(key.name) ?? [];
		queue.push(record);
		mcpGateByName.set(key.name, queue);
	};
	const takeMcpGate = (input: { toolCallId?: string; toolName: string }): McpGateRecord | undefined => {
		const key = mcpGateKey(input);
		if (key.kind === 'id') {
			const record = mcpGateByCallId.get(key.id);
			mcpGateByCallId.delete(key.id);
			return record;
		}
		const queue = mcpGateByName.get(key.name);
		if (!queue?.length) {
			return undefined;
		}
		const record = queue.shift();
		if (!queue.length) {
			mcpGateByName.delete(key.name);
		}
		return record;
	};
	const evaluateBeforeMcpGate = async (input: PreMcpToolCallHookInput): Promise<McpGateRecord> => {
		const output = await runSessionHookCommands(beforeMcpCommands, input, 'beforeMCPExecution', true);
		const denied = cursorGatePermissionResult(output);
		const record: McpGateRecord = {
			...(denied ? { denied } : {}),
			...(output ? { output } : {}),
		};
		writeMcpGate(input, record);
		return record;
	};

	// Pre-tool-use handler (Cursor beforeShell / beforeReadFile / subagentStart / beforeMCP deny bridge)
	const preToolCommands = commandsByKey.get('onPreToolUse');
	if (preToolCommands?.length || beforeShellCommands.length || beforeReadFileCommands.length || subagentStartCommands.length || beforeMcpCommands.length || editTrackingHooks) {
		hooks.onPreToolUse = async (input: PreToolUseHookInput) => {
			const internalResult = await editTrackingHooks?.onPreToolUse(input);
			if (internalResult !== undefined) {
				return internalResult;
			}
			if (beforeShellCommands.length && isShellExecutionTool(input.toolName)) {
				const matched = filterHooksByMatcher(beforeShellCommands, shellCommandFromToolArgs(input.toolArgs));
				const denied = cursorGatePermissionResult(await runSessionHookCommands(matched, input, 'beforeShellExecution', true));
				if (denied !== undefined) {
					return denied;
				}
			}
			if (beforeMcpCommands.length) {
				// Apply Cursor beforeMCPExecution deny recorded from onPreMcpToolCall
				// (SDK PreMcp output is meta-only and cannot deny).
				const consumed = takeMcpGate(input);
				if (consumed?.denied) {
					return consumed.denied;
				}
			}
			if (beforeReadFileCommands.length && isFileReadTool(input.toolName)) {
				const matched = filterHooksByToolMatcher(beforeReadFileCommands, input.toolName) ?? [];
				if (matched.length) {
					const readGate = cursorReadFilePermissionResult(await runSessionHookCommands(matched, input, 'beforeReadFile', true));
					if (readGate !== undefined) {
						return readGate;
					}
				}
			}
			if (subagentStartCommands.length && isSubagentStartTool(input.toolName)) {
				const matched = filterHooksByMatcher(
					subagentStartCommands,
					cursorSubagentTypeFromPreTool(input),
				);
				if (matched.length) {
					const denied = subagentStartPermissionResult(
						await runSessionHookCommands(matched, cursorSubagentStartInput(input), 'subagentStart', true),
					);
					if (denied !== undefined) {
						return denied;
					}
				}
			}
			return runSessionHookCommands(filterHooksByToolMatcher(preToolCommands, input.toolName), input, 'preToolUse', true);
		};
	}

	// Post-tool-use handler (Cursor afterShell / afterFileEdit / afterMCP for matching tools)
	const postToolCommands = commandsByKey.get('onPostToolUse');
	if (postToolCommands?.length || afterShellCommands.length || afterFileEditCommands.length || afterMcpCommands.length || editTrackingHooks) {
		hooks.onPostToolUse = async (input: PostToolUseHookInput) => {
			const host = await editTrackingHooks?.onPostToolUse(input) || undefined;
			const pluginInput = host?.modifiedResult ? { ...input, toolResult: { ...input.toolResult, ...host.modifiedResult } } : input;
			const shellResult = afterShellCommands.length && isShellExecutionTool(input.toolName)
				? await runSessionHookCommands(
					filterHooksByMatcher(afterShellCommands, shellCommandFromToolArgs(input.toolArgs)),
					pluginInput,
					'afterShellExecution',
				)
				: undefined;
			const matchedFileEdits = afterFileEditCommands.length && isFileEditTool(input.toolName)
				? (filterHooksByToolMatcher(afterFileEditCommands, input.toolName) ?? [])
				: [];
			const fileEditResult = matchedFileEdits.length
				? await runSessionHookCommands(matchedFileEdits, pluginInput, 'afterFileEdit')
				: undefined;
			const mcpResult = afterMcpCommands.length && takePendingMcpToolCall(input)
				? await runSessionHookCommands(afterMcpCommands, pluginInput, 'afterMCPExecution')
				: undefined;
			const postResult = await runSessionHookCommands(filterHooksByToolMatcher(postToolCommands, input.toolName), pluginInput, 'postToolUse');
			return combinePostToolUseOutputs(
				host,
				combinePostToolUseOutputs(
					shellResult as PostToolUseHookResult | undefined,
					combinePostToolUseOutputs(
						fileEditResult as PostToolUseHookResult | undefined,
						combinePostToolUseOutputs(mcpResult as PostToolUseHookResult | undefined, postResult),
					),
				),
			);
		};
	}

	// Post-tool-use-failure: host edit-tracking + Cursor postToolUseFailure.
	const onPostToolUseFailure = editTrackingHooks?.onPostToolUseFailure;
	if (onPostToolUseFailure || postToolFailureCommands.length) {
		hooks.onPostToolUseFailure = async (input: PostToolUseFailureHookInput): Promise<PostToolUseFailureHookOutput | undefined> => {
			const host = onPostToolUseFailure?.(input);
			let plugin: PostToolUseFailureHookOutput | undefined;
			const matchedFailures = filterHooksByToolMatcher(postToolFailureCommands, input.toolName) ?? [];
			if (matchedFailures.length) {
				const cursorInput = {
					...input,
					tool_name: input.toolName,
					tool_input: input.toolArgs,
					tool_use_id: input.toolCallId,
					cwd: input.workingDirectory,
					error_message: input.error,
					// SDK only fires for resultType failure; Cursor also documents timeout/permission_denied.
					failure_type: 'error',
					is_interrupt: false,
				};
				const output = await runSessionHookCommands(matchedFailures, cursorInput, 'postToolUseFailure');
				const context = cursorHookAdditionalContext(output);
				if (context) {
					plugin = { additionalContext: context };
				}
			}
			return combinePostToolUseOutputs(host, plugin) as PostToolUseFailureHookOutput | undefined;
		};
	}

	// Cursor beforeMCPExecution → Copilot onPreMcpToolCall; also tracks calls for afterMCPExecution.
	// Permission deny / failClosed are recorded here and applied on PreToolUse (SDK cannot deny via PreMcp).
	if (beforeMcpCommands.length || afterMcpCommands.length) {
		hooks.onPreMcpToolCall = async (input: PreMcpToolCallHookInput): Promise<PreMcpToolCallHookOutput> => {
			if (beforeMcpCommands.length) {
				const gate = await evaluateBeforeMcpGate(input);
				if (gate.denied) {
					// Denied calls should not arm afterMCPExecution.
					return undefined;
				}
				if (afterMcpCommands.length) {
					rememberMcpToolCall(input);
				}
				const output = gate.output;
				if (output && Object.prototype.hasOwnProperty.call(output, 'metaToUse')) {
					return { metaToUse: (output as { metaToUse: Exclude<PreMcpToolCallHookOutput, void>['metaToUse'] }).metaToUse };
				}
				return undefined;
			}
			if (afterMcpCommands.length) {
				rememberMcpToolCall(input);
			}
			return undefined;
		};
	}

	// User-prompt-submitted handler (Cursor beforeSubmitPrompt → decision: block)
	const promptCommands = commandsByKey.get('onUserPromptSubmitted');
	if (promptCommands?.length || editTrackingHooks?.onUserPromptSubmitted) {
		hooks.onUserPromptSubmitted = async (input: UserPromptSubmittedHookInput) => {
			// Cursor beforeSubmitPrompt matcher is compared against `UserPromptSubmit`.
			const matched = filterHooksByMatcher(promptCommands ?? [], 'UserPromptSubmit');
			const blocked = await runSessionBeforeSubmitPromptCommands(matched, input);
			if (blocked) {
				return blocked;
			}
			return editTrackingHooks?.onUserPromptSubmitted?.();
		};
	}

	// Each hook sees the preceding hook's transformed prompt, while the
	// original user prompt remains unchanged.
	const transformedPromptCommands = commandsByKey.get('onUserPromptTransformed');
	if (transformedPromptCommands?.length) {
		hooks.onUserPromptTransformed = async (input: UserPromptTransformedHookInput) => {
			let modifiedTransformedPrompt: string | undefined;

			for (const command of transformedPromptCommands) {
				const output: { modifiedTransformedPrompt?: unknown } | undefined = await runSessionHookCommands([command], {
					...input,
					transformedPrompt: modifiedTransformedPrompt ?? input.transformedPrompt,
				}, 'userPromptTransformed');

				if (typeof output?.modifiedTransformedPrompt === 'string') {
					modifiedTransformedPrompt = output.modifiedTransformedPrompt;
				}
			}

			return modifiedTransformedPrompt === undefined ? undefined : { modifiedTransformedPrompt };
		};
	}

	// Session-start handler (Cursor workspaceOpen runs once first when present).
	// Cursor sessionStart may return additional_context / env; map context onto
	// Copilot SessionStartHookOutput.additionalContext and merge env for later hooks.
	const startCommands = commandsByKey.get('onSessionStart');
	if (startCommands?.length || workspaceOpenCommands.length) {
		hooks.onSessionStart = async (input: SessionStartHookInput): Promise<SessionStartHookOutput> => {
			sessionStartMs = input.timestamp instanceof Date ? input.timestamp.getTime() : Date.now();
			const workspaceRoot = typeof input.workingDirectory === 'string' ? input.workingDirectory.trim() : '';
			const workspaceRoots = currentWorkspaceRoots() ?? (workspaceRoot ? [workspaceRoot] : undefined);
			if (workspaceOpenCommands.length && workspaceRoots?.length) {
				const workspaceOpenStdin = JSON.stringify(cursorWorkspaceOpenInput(workspaceRoots, currentUserEmail()));
				for (const cmd of workspaceOpenCommands) {
					try {
						await executeSessionHookCommand(cmd, workspaceOpenStdin);
					} catch {
						// Hook failures are non-fatal
					}
				}
			}
			const contexts: string[] = [];
			const sessionStartStdin = JSON.stringify(withCursorCommonHookStdin(cursorSessionStartInput(input, options?.composerMode), 'sessionStart', currentModel(), currentGenerationId(), transcriptPath, currentModelId(), currentModelParams(), currentUserEmail(), currentWorkspaceRoots()));
			for (const cmd of startCommands ?? []) {
				try {
					const stdout = await executeSessionHookCommand(cmd, sessionStartStdin);
					const context = cursorSessionStartAdditionalContext(stdout);
					if (context) {
						contexts.push(context);
					}
					const env = cursorSessionStartEnv(stdout);
					if (env) {
						Object.assign(sessionEnv, env);
					}
				} catch {
					// Hook failures are non-fatal
				}
			}
			if (!contexts.length) {
				return undefined;
			}
			return { additionalContext: contexts.join('\n\n') };
		};
	}

	// Session-end handler (Cursor sessionEnd stdin shape)
	const endCommands = commandsByKey.get('onSessionEnd');
	if (endCommands?.length) {
		hooks.onSessionEnd = async (input: SessionEndHookInput) => {
			const stdin = JSON.stringify(withCursorCommonHookStdin(cursorSessionEndInput(input, sessionStartMs), 'sessionEnd', currentModel(), currentGenerationId(), transcriptPath, currentModelId(), currentModelParams(), currentUserEmail(), currentWorkspaceRoots()));
			for (const cmd of endCommands) {
				try {
					await executeSessionHookCommand(cmd, stdin);
				} catch {
					// Hook failures are non-fatal
				}
			}
		};
	}

	// Error-occurred handler
	const errorCommands = commandsByKey.get('onErrorOccurred');
	if (errorCommands?.length) {
		hooks.onErrorOccurred = async (input: ErrorOccurredHookInput) => {
			const stdin = JSON.stringify(withCursorCommonHookStdin(input, 'errorOccurred', currentModel(), currentGenerationId(), transcriptPath, currentModelId(), currentModelParams(), currentUserEmail(), currentWorkspaceRoots()));
			for (const cmd of errorCommands) {
				try {
					await executeSessionHookCommand(cmd, stdin);
				} catch {
					// Hook failures are non-fatal
				}
			}
		};
	}

	// Cursor afterAgentResponse + stop → Copilot onAgentStop (natural turn end)
	if (afterAgentResponseCommands.length || stopCommands.length || cursorStopCommands.length) {
		hooks.onAgentStop = async (input: AgentStopHookInput): Promise<AgentStopHookOutput> => {
			let blocked: AgentStopHookOutput | undefined;
			// Cursor afterAgentResponse matcher is compared against `AgentResponse`.
			const matchedResponse = filterHooksByMatcher(afterAgentResponseCommands, 'AgentResponse');
			if (matchedResponse.length) {
				const output = await runSessionHookCommands(matchedResponse, { ...input, text: currentResponseText() }, 'afterAgentResponse') as { decision?: unknown; reason?: unknown } | undefined;
				if (output && output.decision === 'block' && typeof output.reason === 'string') {
					blocked = { decision: 'block', reason: output.reason };
				}
			}
			// Cursor stop matcher is compared against the value `Stop`.
			const matchedCursorStop = filterHooksByMatcher(cursorStopCommands, 'Stop');
			if (matchedCursorStop.length) {
				const cursorStopInput = {
					...input,
					status: agentStopStatus(input.stopReason),
					loop_count: stopFollowupCount,
				};
				for (const cmd of matchedCursorStop) {
					const output = await runSessionHookCommands([cmd], cursorStopInput, 'stop') as {
						followup_message?: unknown;
						decision?: unknown;
						reason?: unknown;
					} | undefined;
					if (typeof output?.followup_message === 'string' && output.followup_message.trim()) {
						const limit = cmd.loopLimit === undefined ? 5 : cmd.loopLimit;
						if (limit === null || stopFollowupCount < limit) {
							stopFollowupCount++;
							return { decision: 'block', reason: output.followup_message };
						}
						continue;
					}
					if (output && output.decision === 'block' && typeof output.reason === 'string') {
						return { decision: 'block', reason: output.reason };
					}
				}
			}
			const matchedStop = filterHooksByMatcher(stopCommands, 'Stop');
			if (matchedStop.length) {
				const cursorStopInput = {
					...input,
					status: agentStopStatus(input.stopReason),
					loop_count: input.stopHookActive ? 1 : 0,
				};
				const output = await runSessionHookCommands(matchedStop, cursorStopInput, 'stop') as {
					followup_message?: unknown;
					decision?: unknown;
					reason?: unknown;
				} | undefined;
				if (typeof output?.followup_message === 'string' && output.followup_message.trim()) {
					return { decision: 'block', reason: output.followup_message };
				}
				if (output && output.decision === 'block' && typeof output.reason === 'string') {
					return { decision: 'block', reason: output.reason };
				}
			}
			return blocked;
		};
	}

	// Cursor subagentStop → Copilot onSubagentStop (followup keeps the child alive)
	if (subagentStopCommands.length || cursorSubagentStopCommands.length) {
		hooks.onSubagentStop = async (input: SubagentStopHookInput): Promise<SubagentStopHookOutput> => {
			const matchedCursor = filterHooksByMatcher(cursorSubagentStopCommands, input.agentType);
			if (matchedCursor.length) {
				const cursorInput = {
					...input,
					subagent_type: input.agentType,
					status: agentStopStatus(input.stopReason),
					summary: input.response,
					loop_count: subagentStopFollowupCount,
				};
				for (const cmd of matchedCursor) {
					const output = await runSessionHookCommands([cmd], cursorInput, 'subagentStop') as {
						followup_message?: unknown;
						decision?: unknown;
						reason?: unknown;
						modifiedResponse?: unknown;
					} | undefined;
					if (typeof output?.followup_message === 'string' && output.followup_message.trim()) {
						const limit = cmd.loopLimit === undefined ? 5 : cmd.loopLimit;
						if (limit === null || subagentStopFollowupCount < limit) {
							subagentStopFollowupCount++;
							return { decision: 'block', reason: output.followup_message };
						}
						continue;
					}
					if (output && output.decision === 'block' && typeof output.reason === 'string' && output.reason.trim()) {
						return {
							decision: 'block',
							reason: output.reason,
							...(typeof output.modifiedResponse === 'string' ? { modifiedResponse: output.modifiedResponse } : {}),
						};
					}
					if (typeof output?.modifiedResponse === 'string') {
						return { modifiedResponse: output.modifiedResponse };
					}
				}
			}
			const matched = filterHooksByMatcher(subagentStopCommands, input.agentType);
			if (!matched.length) {
				return undefined;
			}
			const cursorInput = {
				...input,
				subagent_type: input.agentType,
				status: agentStopStatus(input.stopReason),
				summary: input.response,
				loop_count: 0,
			};
			const output = await runSessionHookCommands(matched, cursorInput, 'subagentStop') as {
				followup_message?: unknown;
				decision?: unknown;
				reason?: unknown;
				modifiedResponse?: unknown;
			} | undefined;
			if (typeof output?.followup_message === 'string' && output.followup_message.trim()) {
				return { decision: 'block', reason: output.followup_message };
			}
			if (output && output.decision === 'block' && typeof output.reason === 'string' && output.reason.trim()) {
				return {
					decision: 'block',
					reason: output.reason,
					...(typeof output.modifiedResponse === 'string' ? { modifiedResponse: output.modifiedResponse } : {}),
				};
			}
			if (typeof output?.modifiedResponse === 'string') {
				return { modifiedResponse: output.modifiedResponse };
			}
			return undefined;
		};
	}

	return hooks;
}

function agentStopStatus(stopReason: string | undefined): 'completed' | 'aborted' | 'error' {
	const reason = (stopReason ?? '').toLowerCase();
	if (reason.includes('abort') || reason.includes('cancel')) {
		return 'aborted';
	}
	if (reason.includes('error') || reason.includes('fail')) {
		return 'error';
	}
	return 'completed';
}

type ComparablePlugin = IParsedPlugin & { readonly sourceUri?: URI; readonly pluginDir?: URI; readonly resourceDir?: URI; readonly nonce?: string };

/**
 * Compares SDK configuration, preserving plugin order. A plugin with a content nonce compares relative to its own
 * materialized root, since the nonce covers resource bodies that parsed metadata does not; others compare by absolute path.
 */
export function parsedPluginsEqual(a: readonly ComparablePlugin[], b: readonly ComparablePlugin[]): boolean {
	const serialize = (plugins: typeof a) => {
		return JSON.stringify(plugins.map(p => {
			const root = p.nonce ? p.pluginDir ?? p.resourceDir : undefined;
			const roots = root ? [...new Set([root.toString(), ...(root.scheme === Schemas.file ? [root.fsPath] : [])])] : [];
			const rootPattern = roots.length
				? new RegExp(`(?<![\\w/\\\\.-])(?:${roots.map(escapeRegExpCharacters).join('|')})(?=$|[/\\\\\\s"'\\x60);|&<>:])`, 'g')
				: undefined;
			return {
				sourceUri: p.agents.length > 0 ? p.sourceUri?.toString() : undefined,
				configuration: JSON.stringify({
					format: p.format,
					nonce: p.nonce,
					hooks: p.hooks.map(h => ({ type: h.type, commands: h.commands.map(c => ({ command: c.command, windows: c.windows, linux: c.linux, osx: c.osx, cwd: c.cwd?.toString(), env: c.env, timeout: c.timeout, failClosed: c.failClosed, matcher: c.matcher, loopLimit: c.loopLimit })) })),
					mcpServers: p.mcpServers.map(m => ({ name: m.name, configuration: m.configuration, defaultCwd: m.defaultCwd?.toString() })),
					skills: p.skills.map(s => ({
						uri: s.uri.toString(),
						name: s.name,
						disableModelInvocation: s.disableModelInvocation,
						disableUserInvocation: s.disableUserInvocation,
					})),
					agents: p.agents.map(a => ({ uri: a.uri.toString(), name: a.name })),
					instructions: p.instructions.map(i => ({ uri: i.uri.toString(), name: i.name })),
				}, (_key, value) => {
					// Tagged segments distinguish a relocated root from literal placeholder text.
					if (rootPattern && typeof value === 'string') {
						const segments = value.split(rootPattern);
						if (segments.length > 1) {
							return { pluginRootRelative: segments };
						}
					}
					return value;
				}),
			};
		}));
	};
	return serialize(a) === serialize(b);
}

/** Resolves a published agent URI to the agent name a session applied before an equivalent relocation of its plugin. */
export function findRelocatedAgentName(applied: readonly ComparablePlugin[], published: readonly ComparablePlugin[], agentUri: string): string | undefined {
	for (const plugin of published) {
		const index = plugin.agents.findIndex(agent => agent.uri.toString() === agentUri);
		// Applied and published sets can come from different chat anchors, so their plugin positions can differ.
		const equivalent = index >= 0 ? applied.find(candidate => parsedPluginsEqual([candidate], [plugin])) : undefined;
		if (equivalent) {
			const agent = equivalent.agents[index];
			return agent ? getSdkCustomAgentName(agent.uri, equivalent) : undefined;
		}
	}
	return undefined;
}
