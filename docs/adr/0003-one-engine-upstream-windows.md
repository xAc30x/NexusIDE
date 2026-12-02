# One engine, upstream windows

NexusIDE is an Agents window and an editor window over one AI engine, as in Cursor. Code-OSS already ships both windows: the Agents window is the `src/vs/sessions` layer, opened by the main process (`windowsMainService.openAgentsWindow`), and the engine is the Agent Host. NexusIDE uses them as they ship and puts its own work in the seams around them. Every new task is checked against the four rules below; a task that breaks one needs a new decision record first.

**One engine.** Every AI surface runs on the Agent Host: the Agents window, the chat in the editor window and, later, Ctrl+K. There is no second chat engine and no second session store, so a session started in one window is the same session in the other. Context tools live in the Agent Host too, as the codebase index and Instant Grep already do, so every agent gets them. Ctrl+K still runs on `IAIService` and the Claude CLI until it moves onto the Agent Host; nothing else may be added to `IAIService`.

**Upstream owns the windows.** The main process decides which window is the Agents window. The renderer never guesses a window's role. NexusIDE does not fork `src/vs/sessions` or the chat UI; it changes them through `product.json`, configuration defaults and contribution points, so the weekly upstream updates stay cheap.

**NexusIDE owns the seams.** The product's own code goes where upstream leaves a choice: which agent and provider come first (Claude), how the user signs in or pastes a key, the context tools, the defaults, and the name and look. A NexusIDE feature that needs a change inside an upstream file keeps that change small and in as few upstream files as possible; on every upstream update, `node build/upstream.ts verify` checks that NexusIDE still changes the same set of files.

**Hide exactly what is meant.** A feature is hidden by the narrowest setting or registration that hides it, never by a switch that also turns off something else. Upstream's `chat.disableAIFeatures` turns off the Agent Host and the Agents window as well as Copilot, so NexusIDE does not set it.

The custom Agents window of #11 and #12 broke all four rules: an editor tab that a `BroadcastChannel` between windows elected as the Agents window, its own engine and storage, and Copilot hidden by `chat.disableAIFeatures`. It was rejected for that reason, not for its look. Forking `src/vs/sessions` to change its layout was also rejected: the layer changes with every release, and the fork would fall behind as the custom window did.
