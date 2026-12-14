# Claude Session Status

[![CI](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml/badge.svg)](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml)
[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/veghk.claude-session-status)](https://marketplace.visualstudio.com/items?itemName=veghk.claude-session-status)
[![License: MIT](https://img.shields.io/github/license/veghk/claude-session-status)](LICENSE)

A small VS Code tab that lists your Claude Code sessions and what each one is doing right now, so you can tell at a glance which one is waiting for you.

Made for Claude Code only, it reads Claude Code's documented state instead of guessing from log files.

![Claude Sessions tab next to four Claude Code tabs: clicking a waiting session jumps to its tab](media/demo.gif)

## Setup

1. Install [Claude Session Status](https://marketplace.visualstudio.com/items?itemName=veghk.claude-session-status) from the Marketplace, or run `code --install-extension veghk.claude-session-status`.
2. Run **Claude Session Status: Open Claude Sessions** from the Command Palette.

You need Claude Code with `claude agents` (tested with 2.1.341), and either the `claude` CLI on the PATH or the Claude Code extension, which ships a copy of it.

| Setting | Default | Description |
| --- | --- | --- |
| `claudeSessionStatus.claudePath` | empty | Path of the Claude Code CLI, if it is not found on its own |
| `claudeSessionStatus.statusBar` | `true` | Show the waiting and working counts in the status bar |
| `claudeSessionStatus.currentFolderOnly` | `false` | Show only the sessions started in a folder of this window |

## How it works

The extension reads the sessions from [`claude agents --json`](https://code.claude.com/docs/en/agent-view), the documented way to read session state from outside Claude Code. It runs the command whenever a session changes its file in `~/.claude/sessions`, and every 30 seconds in any case. Each session is one row, kept by its session id, so a renamed session keeps its row.

| State | Meaning |
| --- | --- |
| Needs permission | Claude is waiting for you to allow a tool call |
| Needs input | Claude is waiting for an answer |
| Working | Claude is busy |
| Idle | Claude is waiting for your next prompt |
| Done, Failed, Stopped | How a background session ended |
| Not started | A Claude Code tab whose session VS Code has not started yet, as after a window reload |

Waiting sessions come first, the longest wait on top, and the status bar counts them. Clicking a row switches to that session's Claude Code tab in the current window.

Under its state a row shows what the session runs in the background, such as `Idle` over `2 tasks`, and its tooltip lists them. Background Bash commands are counted from the processes of the session, with no setup. A command started during the current turn shows up when the turn ends, since until then it cannot be told apart from Claude's own command.

### Showing subagents

Subagents run inside the session's process, so only [hooks](https://code.claude.com/docs/en/hooks) can report them. Run **Claude Session Status: Show Subagents** to add three hooks to `~/.claude/settings.json`. After that a row reads `2 tasks · 1 agent`, and the task count comes from Claude Code itself. **Stop Showing Subagents** removes them again.

The hooks append each event to `~/.claude/claude-session-status/events.jsonl`, which the extension keeps short. To add them by hand, put this in the `hooks` of your settings:

```json
"Stop": [{ "hooks": [{ "type": "command", "async": true, "command": "f=\"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/claude-session-status/events.jsonl\"; mkdir -p \"${f%/*}\" && awk 1 >> \"$f\"" }] }],
"SubagentStart": [ ...the same ],
"SubagentStop": [ ...the same ]
```

The command needs a POSIX shell, which on Windows is the Git Bash that Claude Code uses.

Apart from these optional hooks the extension changes nothing in your Claude Code setup, and nothing leaves your machine.

Not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic. [MIT](LICENSE) license.
