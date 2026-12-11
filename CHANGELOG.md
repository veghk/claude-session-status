# Changelog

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
