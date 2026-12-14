import { existsSync, promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { EVENTS_FILE, addHooks, parseSettings, removeHooks, writeSettings } from './hooks';
import { removeLegacyHooks } from './legacy';
import { PANEL_VIEW_TYPE, PanelHost, SessionsPanel } from './panel';
import { Session, inFolders } from './sessions';
import { needsAttention } from './state';
import { SessionStore } from './store';
import { tabLabelMatches, withSilentTabs } from './tabs';

const CLAUDE_EXTENSION_ID = 'anthropic.claude-code';
const CLAUDE_PANEL_VIEW_TYPE = 'claudeVSCodePanel';
const FOCUS_GROUP_COMMANDS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'].map(
  (n) => `workbench.action.focus${n}EditorGroup`,
);

export function activate(context: vscode.ExtensionContext): void {
  const store = new SessionStore(claudeCommands, path.join(claudeDir(), 'sessions'), undefined, undefined, path.join(claudeDir(), EVENTS_FILE));
  const host: PanelHost = {
    store,
    sessions: () => withSilentTabs(shown(store.sessions), claudeTabs().map((tab) => tab.label)),
    openSession,
  };

  context.subscriptions.push(
    store,
    statusBar(store),
    vscode.commands.registerCommand('claudeSessionStatus.open', () => SessionsPanel.show(context.extensionUri, host)),
    vscode.commands.registerCommand('claudeSessionStatus.enableSubagents', () => setSubagentHooks(true, store)),
    vscode.commands.registerCommand('claudeSessionStatus.disableSubagents', () => setSubagentHooks(false, store)),
    vscode.window.registerWebviewPanelSerializer(PANEL_VIEW_TYPE, {
      deserializeWebviewPanel: async (panel) => SessionsPanel.restore(panel, context.extensionUri, host),
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeSessionStatus.claudePath')) store.resetCommand();
      if (e.affectsConfiguration('claudeSessionStatus.currentFolderOnly')) store.republish();
    }),
  );

  void cleanUpLegacyHooks();
}

/** All sessions, or with currentFolderOnly those started in a folder of this window. */
function shown(sessions: Session[]): Session[] {
  if (!vscode.workspace.getConfiguration('claudeSessionStatus').get<boolean>('currentFolderOnly', false)) return sessions;
  const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  return folders.length > 0 ? sessions.filter((session) => inFolders(session.cwd, folders)) : sessions;
}

/** The configured CLI, else the one on the PATH, else the copy inside the Claude Code extension. */
function claudeCommands(): string[] {
  const configured = vscode.workspace.getConfiguration('claudeSessionStatus').get<string>('claudePath', '').trim();
  if (configured) return [configured];
  const commands = ['claude'];
  const extension = vscode.extensions.getExtension(CLAUDE_EXTENSION_ID);
  if (extension) {
    const bundled = path.join(extension.extensionPath, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude');
    if (existsSync(bundled)) commands.push(bundled);
  }
  return commands;
}

/** Subagents are known only from hooks, so showing them is opt in. */
async function setSubagentHooks(on: boolean, store: SessionStore): Promise<void> {
  const file = path.join(claudeDir(), 'settings.json');
  const events = path.join(claudeDir(), EVENTS_FILE);
  try {
    const text = await fs.readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? '{}' : Promise.reject(error)));
    const settings = parseSettings(text);
    if (!settings) {
      vscode.window.showErrorMessage(`${file} is not plain JSON, so it was left alone. The README shows the hooks to add by hand.`);
      return;
    }
    if (on) {
      const add = 'Add hooks';
      const answer = await vscode.window.showInformationMessage(
        'Show subagents?',
        { modal: true, detail: `Adds three hooks to ${file}. When a turn or a subagent starts or ends, they append what is still running to ${events}.` },
        add,
      );
      if (answer !== add) return;
      await writeSettings(file, addHooks(settings));
      vscode.window.showInformationMessage('Subagents show up after each session finishes its next turn.');
    } else {
      await writeSettings(file, removeHooks(settings));
      await fs.rm(path.dirname(events), { recursive: true, force: true });
      vscode.window.showInformationMessage('Removed the hooks. The list counts background commands only.');
    }
    store.refresh();
  } catch (error) {
    vscode.window.showErrorMessage(`Could not change ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function cleanUpLegacyHooks(): Promise<void> {
  try {
    if (await removeLegacyHooks(claudeDir())) {
      vscode.window.showInformationMessage(
        'Claude Session Status no longer needs hooks and removed the ones an earlier version added to the Claude Code settings.',
      );
    }
  } catch (error) {
    console.error('Claude Session Status: removing the old hooks failed', error);
  }
}

/** Opens a running session by id, but only when its tab is in this window, so it is never opened twice. */
async function openSession(session: Session): Promise<void> {
  const tab = claudeTabs().find((t) => (session.tabOnly ? session.id === `tab:${t.label}` : tabLabelMatches(t.label, session.title)));
  if (!tab) {
    vscode.window.showInformationMessage(`"${session.title}" is not open in a Claude Code tab in this window.`);
    return;
  }
  // showing a tab also starts a session that is not running yet
  if (!tab.group.isActive) await focusGroupKeepingSizes(tab.group);
  await vscode.commands.executeCommand('workbench.action.openEditorAtIndex', tab.group.tabs.indexOf(tab));
}

/** Focusing a group expands it when it is shrunk to its minimum, so the sizes are put back after. */
async function focusGroupKeepingSizes(group: vscode.TabGroup): Promise<void> {
  const focusGroup = FOCUS_GROUP_COMMANDS[group.viewColumn - 1];
  if (!focusGroup) return;
  const layout = await vscode.commands.executeCommand<unknown>('vscode.getEditorLayout');
  await vscode.commands.executeCommand(focusGroup);
  if (layout) await vscode.commands.executeCommand('vscode.setEditorLayout', layout);
}

function claudeTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter((tab) => tab.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith(CLAUDE_PANEL_VIEW_TYPE));
}

function statusBar(store: SessionStore): vscode.Disposable {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.name = 'Claude Session Status';
  item.command = 'claudeSessionStatus.open';
  item.tooltip = 'Open Claude Sessions';

  const update = () => {
    const sessions = shown(store.sessions);
    const enabled = vscode.workspace.getConfiguration('claudeSessionStatus').get<boolean>('statusBar', true);
    const waiting = sessions.filter((s) => needsAttention(s.state)).length;
    const working = sessions.filter((s) => s.state === 'working').length;
    if (!enabled || (waiting === 0 && working === 0)) {
      item.hide();
      return;
    }
    const parts = [waiting > 0 ? `$(bell-dot) ${waiting} waiting` : '', working > 0 ? `$(loading~spin) ${working} working` : ''];
    item.text = parts.filter(Boolean).join('  ');
    item.backgroundColor = waiting > 0 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    item.show();
  };

  return vscode.Disposable.from(
    item,
    store.onDidChange(update),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeSessionStatus.statusBar')) update();
    }),
  );
}

function claudeDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}
