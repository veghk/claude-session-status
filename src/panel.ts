import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { Session } from './sessions';
import { needsAttention } from './state';
import { SessionStore } from './store';

export const PANEL_VIEW_TYPE = 'claudeSessionStatus.panel';
const TITLE = 'Claude Sessions';

export interface PanelHost {
  readonly store: SessionStore;
  /** The store's sessions plus the Claude Code tabs of this window that have not started. */
  sessions(): Session[];
  hooksInstalled(): Promise<boolean>;
  installHooks(): Promise<void>;
  openSession(session: Session): Promise<void>;
}

type WebviewMessage =
  | { type: 'ready' }
  | { type: 'install' }
  | { type: 'open'; id: string }
  | { type: 'forget'; id: string };

export class SessionsPanel implements vscode.Disposable {
  private static current?: SessionsPanel;

  private readonly disposables: vscode.Disposable[] = [];
  private hooksInstalled = true;

  static show(extensionUri: vscode.Uri, host: PanelHost): void {
    if (SessionsPanel.current) {
      SessionsPanel.current.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(PANEL_VIEW_TYPE, TITLE, vscode.ViewColumn.Active, webviewOptions(extensionUri));
    SessionsPanel.current = new SessionsPanel(panel, extensionUri, host);
  }

  static restore(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, host: PanelHost): void {
    panel.webview.options = webviewOptions(extensionUri);
    SessionsPanel.current = new SessionsPanel(panel, extensionUri, host);
  }

  static async refreshHooksState(): Promise<void> {
    await SessionsPanel.current?.checkHooks();
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    private readonly host: PanelHost,
  ) {
    panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'tab-icon.svg');
    panel.webview.html = html(panel.webview, extensionUri);
    this.disposables.push(
      panel.onDidDispose(() => this.dispose()),
      panel.webview.onDidReceiveMessage((message: WebviewMessage) => this.onMessage(message)),
      host.store.onDidChange(() => this.post()),
      vscode.window.tabGroups.onDidChangeTabs(() => this.post()),
    );
  }

  dispose(): void {
    if (SessionsPanel.current === this) SessionsPanel.current = undefined;
    this.disposables.forEach((d) => d.dispose());
  }

  private async onMessage(message: WebviewMessage): Promise<void> {
    const session = 'id' in message ? this.host.sessions().find((s) => s.id === message.id) : undefined;
    switch (message.type) {
      case 'ready':
        await this.checkHooks();
        break;
      case 'install':
        await this.host.installHooks();
        break;
      case 'open':
        if (session) await this.host.openSession(session);
        break;
      case 'forget':
        if (session && !session.tabOnly) await this.host.store.forget(session.id);
        break;
    }
  }

  private async checkHooks(): Promise<void> {
    this.hooksInstalled = await this.host.hooksInstalled();
    this.post();
  }

  private post(): void {
    const sessions = this.host.sessions();
    const waiting = sessions.filter((s) => needsAttention(s.state)).length;
    this.panel.title = waiting > 0 ? `${TITLE} (${waiting})` : TITLE;
    void this.panel.webview.postMessage({ type: 'update', sessions, hooksInstalled: this.hooksInstalled });
  }
}

function webviewOptions(extensionUri: vscode.Uri): vscode.WebviewOptions & vscode.WebviewPanelOptions {
  return { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')] };
}

function html(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const media = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', file));
  const nonce = randomBytes(16).toString('base64');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${media('panel.css')}">
  <title>${TITLE}</title>
</head>
<body>
  <div id="banner" class="banner" hidden>
    <span>Status hooks are not installed, so Claude Code sessions report nothing yet.</span>
    <button id="install">Install hooks</button>
  </div>
  <ul id="sessions" class="sessions"></ul>
  <p id="empty" class="empty" hidden>No Claude Code sessions in the last hours.</p>
  <script nonce="${nonce}" src="${media('panel.js')}"></script>
</body>
</html>`;
}
