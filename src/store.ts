import { execFile } from 'child_process';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import type { Disposable } from 'vscode';
import { Session, SessionTracker, parseAgents } from './sessions';

const FAST_MS = 3_000;
const SLOW_MS = 15_000;
const WATCHED_MS = 30_000;
const SETTLE_MS = 250;
const TIMEOUT_MS = 15_000;

/**
 * Reads `claude agents --json` whenever a session file changes, and publishes the session list when it changes.
 * Without a session folder to watch it polls instead.
 */
export type RunCli = (command: string) => Promise<string>;

export class SessionStore implements Disposable {
  private readonly tracker = new SessionTracker();
  private readonly changed = new EventEmitter();

  private current: Session[] = [];
  private failure?: string;
  private published = '';
  private timer?: NodeJS.Timeout;
  private polling = false;
  private stale = false;
  private fast = false;
  private watcher?: fs.FSWatcher;
  private disposed = false;
  private working?: string;

  /**
   * @param commands candidate claude executables, tried in order until one runs
   * @param sessionDir folder where each running session keeps a file
   * @param run runs `<command> agents --json` and resolves with its output
   */
  constructor(
    private readonly commands: () => string[],
    private readonly sessionDir: string,
    private readonly run: RunCli = runAgents,
  ) {
    this.schedule(0);
  }

  onDidChange(listener: () => void): Disposable {
    this.changed.on('change', listener);
    return { dispose: () => this.changed.off('change', listener) };
  }

  get sessions(): Session[] {
    return this.current;
  }

  /** Why the last poll failed, if it did. */
  get error(): string | undefined {
    return this.failure;
  }

  /** Without a watched folder, polls every few seconds while the list is on screen, and less often otherwise. */
  setFast(fast: boolean): void {
    this.fast = fast;
    if (fast) this.refresh();
  }

  refresh(): void {
    this.schedule(0);
  }

  /** Looks for the CLI again, after its setting changed. */
  resetCommand(): void {
    this.working = undefined;
    this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.watcher?.close();
    this.changed.removeAllListeners();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    if (!this.disposed) this.timer = setTimeout(() => void this.poll(), delay);
  }

  private watch(): void {
    if (this.watcher || this.disposed) return;
    try {
      this.watcher = fs.watch(this.sessionDir, () => this.schedule(SETTLE_MS));
      this.watcher.on('error', () => {
        this.watcher?.close();
        this.watcher = undefined;
      });
    } catch {
      this.watcher = undefined;
    }
  }

  private async poll(): Promise<void> {
    if (this.polling) {
      this.stale = true;
      return;
    }
    this.polling = true;
    this.stale = false;
    this.watch();
    try {
      const output = await this.agentsJson();
      this.publish(this.tracker.update(parseAgents(output)), undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.publish(this.current, message.split('\n')[0]);
    } finally {
      this.polling = false;
      this.schedule(this.stale ? 0 : this.idleDelay());
    }
  }

  private idleDelay(): number {
    if (this.watcher) return WATCHED_MS;
    return this.fast ? FAST_MS : SLOW_MS;
  }

  private async agentsJson(): Promise<string> {
    const candidates = this.working ? [this.working] : this.commands();
    let missing: Error | undefined;
    for (const command of candidates) {
      try {
        const output = await this.run(command);
        this.working = command;
        return output;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        missing = error as Error;
      }
    }
    this.working = undefined;
    throw new Error(`Claude Code CLI not found (${missing?.message ?? 'no candidates'}). Set claudeSessionStatus.claudePath.`);
  }

  private publish(sessions: Session[], failure: string | undefined): void {
    const serialized = JSON.stringify([sessions, failure]);
    if (this.disposed || serialized === this.published) return;
    this.current = sessions;
    this.failure = failure;
    this.published = serialized;
    this.changed.emit('change');
  }
}

function runAgents(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ['agents', '--json'],
      { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}
