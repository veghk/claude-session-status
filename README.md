# Claude Session Status

[![CI](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml/badge.svg)](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/veghk/claude-session-status)](https://github.com/veghk/claude-session-status/releases/latest)
[![License: MIT](https://img.shields.io/github/license/veghk/claude-session-status)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/veghk/claude-session-status?style=social)](https://github.com/veghk/claude-session-status/stargazers)

A small VS Code tab that lists your Claude Code sessions and what each one is doing right now, so you can tell at a glance which one is waiting for you.

![Claude Sessions tab next to four Claude Code tabs: clicking a waiting session jumps to its tab](media/demo.gif)

## What it shows

![Claude Sessions tab](media/screenshot.png)

| State | Meaning |
| --- | --- |
| Needs permission | Claude is waiting for you to allow a tool call |
| Needs input | Claude is waiting for an answer, for example to a question it asked |
| Working | Claude is busy |
| Idle | Claude is waiting for your next prompt |
| Done, Failed, Stopped | How a background session ended |
| Not started | A Claude Code tab whose session is not running yet |

Sessions that are waiting for you are listed first, with the longest wait on top. The tab title and the status bar show how many are waiting. Click a row to switch to that session's Claude Code tab.

The status bar counts the sessions that are waiting or working, even while the tab is closed, and turns yellow while any of them is waiting. Click it to open the tab.

![Status bar: 1 waiting, 3 working](media/statusbar.png)

Every running session shows up: tabs of the Claude Code extension in any VS Code window, terminal sessions and background sessions.

After a window reload, VS Code starts the session of a Claude Code tab only when you open the tab. Until then the list shows that tab as Not started, and clicking it opens the tab.

## How it works

The extension runs [`claude agents --json`](https://code.claude.com/docs/en/agent-view), the documented way to read session state from outside Claude Code. It runs the command when a file in `~/.claude/sessions` changes, as each running session updates its file there when its state changes, and every 30 seconds in any case. Without that folder it checks every 3 seconds while the tab is visible and every 15 seconds otherwise. Sessions are told apart by their session id, so a renamed session stays the same row with its new name.

It changes nothing in your Claude Code setup, and nothing leaves your machine.

## Getting started

1. Install the extension: download the `.vsix` from [Releases](https://github.com/veghk/claude-session-status/releases), then run `code --install-extension claude-session-status-<version>.vsix`.
2. Run **Claude Session Status: Open Claude Sessions** from the Command Palette.

## Requirements

- Claude Code with `claude agents`. Tested with 2.1.341.
- The `claude` CLI on the PATH, or the Claude Code extension, which ships a copy of it. Set `claudeSessionStatus.claudePath` to use another one.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `claudeSessionStatus.statusBar` | `true` | Show the waiting and working counts in the status bar |
| `claudeSessionStatus.claudePath` | empty | Path of the Claude Code CLI |

## Upgrading from 0.1

Versions 0.1.x read the state through hooks in `~/.claude/settings.json`. Version 0.2 removes those entries and the `~/.claude/session-status` folder the first time it starts, and leaves the rest of your settings alone.

## Known limitations

- Clicking a row opens the session only when its tab is in the current window, so a session is never opened twice. Sessions in the terminal or in another window just show their state.
- Not started rows are found by tab label, as a tab whose session is not running has no session id yet.
- Each check starts the CLI once, which takes about 0.2 s. The session folder is only a signal to check again: its files are internal to Claude Code, so the extension never reads them.

## Contributing

Bug reports and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). If the extension saves you some tab switching, a ⭐ on the repo helps others find it.

## Development

```sh
npm install
npm test
npm run package
```

## License

[MIT](LICENSE)

Not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic.
