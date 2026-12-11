import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { HookInstaller } from './hooks';
import { PANEL_VIEW_TYPE, PanelHost, SessionsPanel } from './panel';
import { Session } from './sessions';
import { needsAttention } from './state';
import { SessionStore } from './store';
import { tabLabelMatches, withOpenTabs } from './tabs';

const CLAUDE_PANEL_VIEW_TYPE = 'claudeVSCodePanel';
const FOCUS_GROUP_COMMANDS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'].map(
  (n) => `workbench.action.focus${n}EditorGroup`,
);

export function activate(context: vscode.ExtensionContext): void {
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const installer = new HookInstaller(claudeDir, path.join(context.extensionPath, 'hook', 'hook.sh'));
  const store = new SessionStore(path.join(claudeDir, 'session-status', 'sessions'));

  const host: PanelHost = {
    store,
    sessions: () => withOpenTabs(store.sessions, claudeTabs().map((tab) => tab.label)),
    hooksInstalled: async () => (await installer.status()) !== 'missing',
    installHooks: () => installHooks(installer),
    openSession,
  };

  context.subscriptions.push(
    store,
    statusBar(store),
    vscode.commands.registerCommand('claudeSessionStatus.open', () => SessionsPanel.show(context.extensionUri, host)),
    vscode.commands.registerCommand('claudeSessionStatus.installHooks', () => installHooks(installer)),
    vscode.commands.registerCommand('claudeSessionStatus.uninstallHooks', () => uninstallHooks(installer)),
    vscode.window.registerWebviewPanelSerializer(PANEL_VIEW_TYPE, {
      deserializeWebviewPanel: async (panel) => SessionsPanel.restore(panel, context.extensionUri, host),
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeSessionStatus')) store.refresh();
    }),
  );

  void upgradeHooks(installer);
}

/** Brings hooks and hook.sh from an older version of the extension up to date. */
async function upgradeHooks(installer: HookInstaller): Promise<void> {
  try {
    const status = await installer.status();
    if (status === 'outdated') await installer.install();
    else if (status === 'installed') await installer.syncScript();
  } catch (error) {
    console.error('Claude Session Status: updating the hooks failed', error);
  }
}

async function installHooks(installer: HookInstaller): Promise<void> {
  try {
    await installer.install();
    vscode.window.showInformationMessage(
      'Claude Session Status hooks installed. Sessions show up as soon as they do something.',
    );
  } catch (error) {
    vscode.window.showErrorMessage(`Installing the hooks failed: ${errorText(error)}`);
  }
  await SessionsPanel.refreshHooksState();
}

async function uninstallHooks(installer: HookInstaller): Promise<void> {
  try {
    await installer.uninstall();
    vscode.window.showInformationMessage('Claude Session Status hooks removed from the Claude Code settings.');
  } catch (error) {
    vscode.window.showErrorMessage(`Removing the hooks failed: ${errorText(error)}`);
  }
  await SessionsPanel.refreshHooksState();
}

/** Brings the session's Claude Code tab to front, if this window has it open. */
async function openSession(session: Session): Promise<void> {
  const tab = claudeTabs().find((t) =>
    session.tabOnly ? session.id === `tab:${t.label}` : tabLabelMatches(t.label, session.title),
  );
  if (!tab) {
    vscode.window.showInformationMessage(`"${session.title}" is not open in a Claude Code tab in this window.`);
    return;
  }
  try {
    const focusGroup = FOCUS_GROUP_COMMANDS[tab.group.viewColumn - 1];
    if (focusGroup) await vscode.commands.executeCommand(focusGroup);
    await vscode.commands.executeCommand('workbench.action.openEditorAtIndex', tab.group.tabs.indexOf(tab));
  } catch (error) {
    vscode.window.showErrorMessage(`Could not switch to the session: ${errorText(error)}`);
  }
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
    const sessions = store.sessions;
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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
