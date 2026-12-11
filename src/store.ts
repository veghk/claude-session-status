import { watch, FSWatcher } from 'fs';
import * as vscode from 'vscode';
import { Session, SessionReader } from './sessions';

const DEBOUNCE_MS = 150;
const POLL_MS = 15_000;

/** Watches the status folder and publishes the session list when it changes. */
export class SessionStore implements vscode.Disposable {
  private readonly reader: SessionReader;
  private readonly changed = new vscode.EventEmitter<Session[]>();
  readonly onDidChange = this.changed.event;

  private current: Session[] = [];
  private published = '';
  private watcher?: FSWatcher;
  private timer?: NodeJS.Timeout;
  private readonly poll: NodeJS.Timeout;
  private queue = Promise.resolve();
  private disposed = false;

  constructor(private readonly dir: string) {
    this.reader = new SessionReader(dir);
    this.poll = setInterval(() => this.refresh(), POLL_MS);
    this.refresh();
  }

  get sessions(): Session[] {
    return this.current;
  }

  refresh(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.queue = this.queue.then(() => this.load());
    }, DEBOUNCE_MS);
  }

  async forget(id: string): Promise<void> {
    await this.reader.forget(id);
    this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.poll);
    clearTimeout(this.timer);
    this.watcher?.close();
    this.changed.dispose();
  }

  /** The folder appears with the first event, and may be deleted later. */
  private ensureWatcher(): void {
    if (this.watcher || this.disposed) return;
    try {
      const watcher = watch(this.dir, () => this.refresh());
      watcher.on('error', () => {
        watcher.close();
        if (this.watcher === watcher) this.watcher = undefined;
      });
      this.watcher = watcher;
    } catch {
      // not there yet, the next poll tries again
    }
  }

  private async load(): Promise<void> {
    if (this.disposed) return;
    this.ensureWatcher();
    const hours = vscode.workspace.getConfiguration('claudeSessionStatus').get<number>('hideAfterHours', 12);
    try {
      const sessions = await this.reader.read(hours * 3_600_000);
      const serialized = JSON.stringify(sessions);
      if (this.disposed || serialized === this.published) return;
      this.current = sessions;
      this.published = serialized;
      this.changed.fire(sessions);
    } catch (error) {
      console.error('Claude Session Status: reading sessions failed', error);
    }
  }
}
