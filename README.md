# Claude Session Status

[![CI](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml/badge.svg)](https://github.com/veghk/claude-session-status/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/veghk/claude-session-status)](https://github.com/veghk/claude-session-status/releases/latest)
[![License: MIT](https://img.shields.io/github/license/veghk/claude-session-status)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/veghk/claude-session-status?style=social)](https://github.com/veghk/claude-session-status/stargazers)

A small VS Code tab that lists your Claude Code sessions and what each one is doing right now, so you can tell at a glance which one is waiting for you.

![A lead session and its helper agents in the Claude Sessions tab](media/demo.gif)

## What it shows

![Claude Sessions tab](media/screenshot.png)

| State | Meaning |
| --- | --- |
| Needs permission | Claude is waiting for you to allow a tool call |
| Asking | Claude asked you a question |
| Working | Claude is busy with a turn |
| Done | The turn finished |
| Interrupted | You stopped the turn |
| Error | The turn ended with an API error |
| Idle | The session started but has no prompt yet |
| Not started | A Claude Code tab whose session has not started yet, for example after a window reload |

Sessions that are waiting for you are listed first, with the longest wait on top. The tab title and the status bar show how many are waiting. Click a row to switch to that session's Claude Code tab.

After a window reload, Claude Code starts a tab's session only when you open the tab, so until then the session cannot report anything. The list still shows these tabs, as Not started.

Sessions from the Claude Code extension and from the terminal both show up, whichever VS Code window they run in.

## How it works

The extension adds a few [hooks](https://code.claude.com/docs/en/hooks) to `~/.claude/settings.json`. Claude Code runs them when a session changes state, and they call a short bash script that keeps the latest event of each session in a small file under `~/.claude/session-status/sessions/`. The tab watches that folder.

Nothing leaves your machine. The only other thing the extension reads is the session transcript, to get the session title.

## Getting started

1. Install the extension: download the `.vsix` from [Releases](https://github.com/veghk/claude-session-status/releases), then run `code --install-extension claude-session-status-<version>.vsix`.
2. Run **Claude Session Status: Open Claude Sessions** from the Command Palette.
3. Click **Install hooks** in the banner.

Claude Code picks up the hooks right away, so running sessions show up as soon as they do something.

## Requirements

- Claude Code with hooks. Tested with 2.1.341; older versions may not know every hook event the extension uses.
- bash. On Windows, that is Git Bash from Git for Windows, which Claude Code uses as well.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `claudeSessionStatus.hideAfterHours` | `12` | Hide sessions that reported nothing for this many hours |
| `claudeSessionStatus.statusBar` | `true` | Show the waiting and working counts in the status bar |

## Uninstalling

Run **Claude Session Status: Remove Hooks** first, then uninstall the extension. This takes only the extension's own entries out of `settings.json`. You can delete `~/.claude/session-status` afterwards.

## Known limitations

- Clicking a row switches to the session's tab only in the current window. Sessions in the terminal or in another window just show their state.
- Claude Code sends no event when you allow a tool call, so the row keeps saying Needs permission until that tool finishes.
- Each hooked tool call starts bash once. That takes about 45 ms with Git Bash on Windows and a few ms on macOS and Linux.
- If a session is killed without ending properly, it stays in the list until it is older than `hideAfterHours`. Hover over it and click the × to remove it.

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
