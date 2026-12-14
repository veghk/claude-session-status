# Claude Session Status

[![CI](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml/badge.svg)](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/veghk/claude-session-status)](https://github.com/veghk/claude-session-status/releases/latest)
[![License: MIT](https://img.shields.io/github/license/veghk/claude-session-status)](LICENSE)

A small VS Code tab that lists your Claude Code sessions and what each one is doing right now, so you can tell at a glance which one is waiting for you.

![Claude Sessions tab next to four Claude Code tabs: clicking a waiting session jumps to its tab](media/demo.gif)

## Setup

1. Download the `.vsix` from [Releases](https://github.com/veghk/claude-session-status/releases) and run `code --install-extension claude-session-status-<version>.vsix`.
2. Run **Claude Session Status: Open Claude Sessions** from the Command Palette.

You need Claude Code with `claude agents` (tested with 2.1.341), and either the `claude` CLI on the PATH or the Claude Code extension, which ships a copy of it.

| Setting | Default | Description |
| --- | --- | --- |
| `claudeSessionStatus.claudePath` | empty | Path of the Claude Code CLI, if it is not found on its own |
| `claudeSessionStatus.statusBar` | `true` | Show the waiting and working counts in the status bar |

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

The extension changes nothing in your Claude Code setup, and nothing leaves your machine.

Not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic. [MIT](LICENSE) license.
