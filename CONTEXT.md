# NexusIDE

NexusIDE is a desktop AI IDE: an editor window and an Agents window over one Agent Host. This glossary is the project's own words for that product.

## Language

**Editor window**:
The Code-OSS workbench window used to browse the open project's folder tree, review diffs, and edit code by hand.
_Avoid_: IDE window, main window, VS Code window.

**Agents window**:
The upstream Code-OSS sessions window used to plan work, run agent chats, and delegate tasks. NexusIDE does not replace or rewrite this window.
_Avoid_: custom Agents window, Agent tab, Linear window.

**Workspace board**:
The progress board for the application currently open in NexusIDE. It shows what is done, in progress, and still needed for that app.
_Avoid_: NexusIDE roadmap, product backlog, Cursor parity checklist.

**NexusIDE roadmap**:
The plan for building NexusIDE itself. It is not the Workspace board.
_Avoid_: Workspace board, app board.

**Milestone**:
A group of Modules that together make one shippable version of the open app.
_Avoid_: Module, release, version, sprint.

**Module**:
A shippable slice of the open app on the Workspace board, with a goal, acceptance checks, and a status of Locked, Ready, In Progress, or Done.
_Avoid_: issue, ticket, folder, chat, feature area, Milestone.

**Task**:
One concrete piece of work inside a Module, with its own done check.
_Avoid_: issue, ticket, chat, file, folder.

**Issue**:
A backlog ticket for a bug, chore, or request. It is not a Module or a Task, and it is not on the Workspace board by default.
_Avoid_: Module, Task.
