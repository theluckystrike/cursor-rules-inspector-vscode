# AI Rules & CLAUDE.md Inspector for VS Code

Open AI coding rule files in the editor. Raw `.cursorrules`, `.cursor/rules/*.mdc`, `CLAUDE.md`, `AGENTS.md` and `.github/copilot-instructions.md` files grow over time and collect duplicate directives, contradictory instructions, hidden secrets and bloated prompts. Reading those files as plain text hides the token cost of each section and makes conflicts easy to miss. This extension parses AI rule files locally with plain JavaScript, without an external binary or data upload.

![AI Rules & CLAUDE.md Inspector showing rule sections, frontmatter globs, token budget and conflict warnings](images/screenshot.png)

## What it opens

- Cursor rules (`.cursorrules`, `.cursor/rules/*.mdc`) including YAML frontmatter (`description`, `globs`, `alwaysApply`).
- Repository AI guides (`CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`).
- Nothing to install, nothing uploaded.

## The free part

- Rule sections table: lists every heading and block with line range, directive count, estimated token budget and status badge.
- Frontmatter & Globs tab: parses `.mdc` frontmatter keys (`description`, `globs`, `alwaysApply`) and checks glob syntax.
- Findings & Conflicts tab: flags conflicting rules (such as tabs vs spaces or npm vs pnpm), duplicate directives, hardcoded API tokens (`sk-`, `ghp_`, `Bearer`), unencrypted `http://` URLs and oversized token budgets.
- Search and filter: filter sections by text or status offline.

## The Pro tools, with 1 free try

Pro adds the audit, comparison and export steps: run an offline Markdown conflict and token-budget audit across one file or a workspace folder, compare two AI rule files such as `CLAUDE.md` and `.cursorrules` in Markdown, or export a normalized Markdown and JSON team rules pack locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain Markdown

AI coding rule files sit at the top of every prompt context window. Large sections burn context tokens on every turn, while contradictory rules cause inconsistent output. A local inspector shows per-section token cost, frontmatter globs, duplicate directives and leaked secrets on one screen, offline.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-cursor-rules-inspector/](https://vscode.zovo.one/extensions/zovo-cursor-rules-inspector/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
