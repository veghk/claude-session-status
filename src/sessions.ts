import { promises as fs } from 'fs';
import * as path from 'path';
import { HookRecord, SessionState, needsAttention, stateOf, stateRank } from './state';

export interface Session {
  id: string;
  state: SessionState;
  /** When the session entered its current state, in ms since epoch. */
  since: number;
  title: string;
  cwd: string;
  /** A Claude Code tab whose session has not started since VS Code opened. */
  tabOnly?: boolean;
}

export interface Entry {
  session: string;
  agent?: string;
  state: SessionState;
  record: HookRecord;
  mtime: number;
}

export interface Titles {
  custom?: string;
  generated?: string;
}

interface TitleScan extends Titles {
  /** Bytes of the transcript already scanned, always at a line start. */
  offset: number;
}

const FILE_NAME = /^([A-Za-z0-9-]+)(?:\.([A-Za-z0-9_-]+))?\.json$/;
const TAIL_BYTES = 256 * 1024;
const CHUNK_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;

export class SessionReader {
  private readonly entries = new Map<string, { mtime: number; entry?: Entry }>();
  private readonly states = new Map<string, { state: SessionState; since: number }>();
  private readonly titles = new Map<string, TitleScan>();

  constructor(private readonly dir: string) {}

  async read(maxAgeMs: number, now = Date.now()): Promise<Session[]> {
    const entries = await this.readEntries();
    const sessions: Session[] = [];
    for (const main of entries) {
      if (main.agent || main.mtime < now - maxAgeMs) continue;
      const subagents = entries.filter((e) => e.agent && e.session === main.session);
      const current = combine(main, subagents);
      sessions.push({
        id: main.session,
        state: current.state,
        since: this.since(main.session, current),
        title: (await this.title(main.record.transcript_path)) ?? fallbackTitle(main.record.cwd),
        cwd: main.record.cwd ?? '',
      });
    }
    for (const id of this.states.keys()) {
      if (!sessions.some((s) => s.id === id)) this.states.delete(id);
    }
    return sortSessions(sessions);
  }

  async forget(id: string): Promise<void> {
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    const own = names.filter((n) => FILE_NAME.exec(n)?.[1] === id);
    await Promise.all(own.map((n) => fs.rm(path.join(this.dir, n), { force: true })));
  }

  /** Keeps the time of the last state change; every event refreshes the file time. */
  private since(id: string, current: { state: SessionState; since: number }): number {
    const known = this.states.get(id);
    if (known?.state === current.state) return known.since;
    this.states.set(id, current);
    return current.since;
  }

  private async readEntries(): Promise<Entry[]> {
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    for (const name of this.entries.keys()) {
      if (!names.includes(name)) this.entries.delete(name);
    }
    const entries = await Promise.all(names.map((name) => this.readEntry(name)));
    return entries.filter((e): e is Entry => e !== undefined);
  }

  private async readEntry(name: string): Promise<Entry | undefined> {
    const match = FILE_NAME.exec(name);
    if (!match) return undefined;
    const file = path.join(this.dir, name);
    const cached = this.entries.get(name);
    let mtime: number;
    let text: string;
    try {
      mtime = (await fs.stat(file)).mtimeMs;
      if (cached && cached.mtime === mtime) return cached.entry;
      text = await fs.readFile(file, 'utf8');
    } catch {
      return undefined;
    }
    const entry = parseEntry(text, match[1], match[2], mtime);
    // a write in progress parses badly: show the last good state and retry next time
    if (!entry) return cached?.entry;
    this.entries.set(name, { mtime, entry });
    return entry;
  }

  private async title(transcript: string | undefined): Promise<string | undefined> {
    if (!transcript) return undefined;
    let scan = this.titles.get(transcript);
    try {
      const { size } = await fs.stat(transcript);
      if (!scan || size < scan.offset) scan = await scanTranscript(transcript, size);
      else if (size > scan.offset) scan = await scanRange(transcript, scan, size);
      this.titles.set(transcript, scan);
    } catch {
      // keep what we had
    }
    return scan && titleOf(scan);
  }
}

/** Only the first line counts: two writers racing can leave a tail behind it. */
function parseEntry(text: string, session: string, agent: string | undefined, mtime: number): Entry | undefined {
  try {
    const record = JSON.parse(text.split('\n', 1)[0]) as HookRecord;
    const state = stateOf(record);
    return state && { session, agent, state, record, mtime };
  } catch {
    return undefined;
  }
}

/** A subagent waiting for the user, or still busy after the main turn ended, outranks the main state. */
export function combine(main: Entry, subagents: Entry[]): { state: SessionState; since: number } {
  const current = subagents.filter((s) => main.state === 'working' || s.mtime >= main.mtime);
  const waiting = current.filter((s) => needsAttention(s.state)).sort((a, b) => a.mtime - b.mtime)[0];
  if (waiting) return { state: waiting.state, since: waiting.mtime };
  const busy = current.find((s) => s.state === 'working');
  if (busy && main.state !== 'working') return { state: 'working', since: busy.mtime };
  return { state: main.state, since: main.mtime };
}

/** Waiting sessions first, longest wait on top; then the rest, newest first. */
export function sortSessions(sessions: Session[]): Session[] {
  return [...sessions].sort((a, b) => {
    const byState = stateRank(a.state) - stateRank(b.state);
    if (byState !== 0) return byState;
    return needsAttention(a.state) ? a.since - b.since : b.since - a.since;
  });
}

/** The tab title: the latest rename, else the latest generated title. */
export function titleOf(titles: Titles): string | undefined {
  return titles.custom ?? titles.generated;
}

/** Updates titles with the entries found in complete transcript lines. */
export function scanTitles(text: string, titles: Titles = {}): Titles {
  const result = { ...titles };
  for (const line of text.split('\n')) {
    if (line.includes('"custom-title"')) {
      const entry = parseLine(line);
      if (entry?.type === 'custom-title' && entry.customTitle) result.custom = entry.customTitle;
    } else if (line.includes('"ai-title"')) {
      const entry = parseLine(line);
      if (entry?.type === 'ai-title' && entry.aiTitle) result.generated = entry.aiTitle;
    }
  }
  return result;
}

/** Claude Code repeats the title entries, so the tail usually has them. */
async function scanTranscript(transcript: string, size: number): Promise<TitleScan> {
  const start = Math.max(0, size - TAIL_BYTES);
  const tail = await scanRange(transcript, { offset: start }, size);
  return start === 0 || titleOf(tail) ? tail : scanRange(transcript, { offset: 0 }, size);
}

async function scanRange(transcript: string, from: TitleScan, size: number): Promise<TitleScan> {
  const handle = await fs.open(transcript, 'r');
  try {
    let { offset, ...titles } = from;
    const buffer = Buffer.alloc(CHUNK_BYTES);
    while (offset < size) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, size - offset), offset);
      if (bytesRead === 0) break;
      const end = buffer.lastIndexOf(NEWLINE, bytesRead - 1);
      if (end === -1) {
        // a line longer than a chunk is never a title entry, and an unfinished last line waits
        if (bytesRead < CHUNK_BYTES) break;
        offset += bytesRead;
        continue;
      }
      titles = scanTitles(buffer.toString('utf8', 0, end), titles);
      offset += end + 1;
    }
    return { ...titles, offset };
  } finally {
    await handle.close();
  }
}

function parseLine(line: string): { type?: string; customTitle?: string; aiTitle?: string } | undefined {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function fallbackTitle(cwd: string | undefined): string {
  return cwd?.split(/[\\/]+/).filter(Boolean).pop() ?? 'Untitled session';
}
