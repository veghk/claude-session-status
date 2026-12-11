import { execFile } from 'child_process';
import * as vscode from 'vscode';
import { Session, SessionTracker, parseAgents } from './sessions';

const FAST_MS = 3_000;
const SLOW_MS = 15_000;
const TIMEOUT_MS = 15_000;

/** Polls `claude agents --json` and publishes the session list when it changes. */
export class SessionStore implements vscode.Disposable {
  private readonly tracker = new SessionTracker();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  private current: Session[] = [];
  private failure?: string;
  private published = '';
  private timer?: NodeJS.Timeout;
  private polling = false;
  private fast = false;
  private disposed = false;
  private working?: string;

  /** @param commands candidate claude executables, tried in order until one runs */
  constructor(private readonly commands: () => string[]) {
    this.schedule(0);
  }

  get sessions(): Session[] {
    return this.current;
  }

  /** Why the last poll failed, if it did. */
  get error(): string | undefined {
    return this.failure;
  }

  /** Polls every few seconds while the list is on screen, and less often otherwise. */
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
    this.changed.dispose();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    if (!this.disposed) this.timer = setTimeout(() => void this.poll(), delay);
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const output = await this.agentsJson();
      this.publish(this.tracker.update(parseAgents(output)), undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.publish(this.current, message.split('\n')[0]);
    } finally {
      this.polling = false;
      this.schedule(this.fast ? FAST_MS : SLOW_MS);
    }
  }

  private async agentsJson(): Promise<string> {
    const candidates = this.working ? [this.working] : this.commands();
    let missing: Error | undefined;
    for (const command of candidates) {
      try {
        const output = await run(command);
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
    this.changed.fire();
  }
}

function run(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      ['agents', '--json'],
      { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}
