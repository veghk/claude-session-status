# Changelog

## 0.2.4

- Describe the extension with the words people search the Marketplace for
- List the background tasks and subagents of a session in its row's tooltip
- Add `claudeSessionStatus.currentFolderOnly` to show only the sessions started in a folder of this window
- Link the issues and the repository from the Marketplace page

## 0.2.3

- Keep the editor group sizes when a click switches to a tab in a group shrunk to its minimum
- Show how many Bash commands a session runs in the background, under its state
- Optionally show subagents too, through hooks that a command adds to the Claude Code settings

## 0.2.2

- Switch to a running session's tab directly instead of through a `vscode://` link, which did not always reach the window
- Add an end-to-end check that clicks through the tab in a second VS Code window

## 0.2.1

- Check the sessions when a session file changes instead of every few seconds, so a change shows up at once
- Show the Claude Code tabs whose session is not running yet, as after a window reload, and open them on click

## 0.2.0

- Read the sessions from `claude agents --json`, the documented interface, instead of hooks and transcripts
- Tell sessions apart by session id, so renaming a session keeps its row
- Open a session by id through the Claude Code extension's documented link
- Remove the hooks and files that 0.1.x installed

## 0.1.1

- List the Claude Code tabs whose session has not started yet, as after a window reload
- Switch tabs with VS Code's own commands, so it works for those tabs too

## 0.1.0

First release.

- Claude Sessions tab with the live state of every Claude Code session
- Waiting and working counts in the status bar
- Click a session to switch to its Claude Code tab
- Commands to install and remove the hooks
