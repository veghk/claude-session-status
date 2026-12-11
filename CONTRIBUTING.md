# Contributing

Thanks for taking a look. Issues and pull requests are both welcome.

## Reporting a bug

Open an issue with:

- your OS, VS Code version and Claude Code version (`claude --version`)
- what the Claude Sessions tab showed, and what you expected
- if a session shows the wrong state, its entry from `claude agents --json`

## Working on the code

```sh
npm install
npm test          # compiles and runs the unit tests
npm run package   # builds the .vsix
```

Press F5 in VS Code to start an Extension Development Host with the extension loaded.

- `src/` is the extension (TypeScript)
- `media/` holds the webview script and styles of the tab
- `scripts/demo.py` renders `media/demo.gif` and `media/screenshot.png` from that script and those styles, so both stay in step with the tab. It needs Python with Pillow and Playwright (`pip install pillow playwright`, then `playwright install chromium`): run `python scripts/demo.py`

Keep pull requests small and focused, add a test when you change how a state is worked out, and add a line to `CHANGELOG.md`.

Issues labelled [good first issue](https://github.com/veghk/claude-session-status/labels/good%20first%20issue) are a good place to start.
