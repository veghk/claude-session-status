import { execFile } from 'child_process';

/** Claude Code runs each Bash command through its shell snapshot, so the command line names it. */
const MARK = 'shell-snapshots';
const TIMEOUT_MS = 10_000;

export interface Shell {
  /** The process that started the shell: a session's pid for its own commands. */
  parent: number;
  /** Start time in ms since epoch. */
  started: number;
  /** The command Claude Code ran, when it can be read from the shell's command line. */
  command?: string;
}

export type ListShells = () => Promise<Shell[]>;

/** The Bash commands Claude Code sessions are running now. */
export async function listShells(): Promise<Shell[]> {
  if (process.platform === 'win32') {
    const script = `Get-CimInstance Win32_Process -Filter "CommandLine LIKE '%${MARK}%'" | ForEach-Object { "$($_.ParentProcessId) $(([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()) $($_.CommandLine -replace '\\s*\\r?\\n\\s*', ' ')" }`;
    return parseWindows(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]));
  }
  return parsePs(await run('ps', ['-A', '-o', 'ppid=,etime=,command=']), Date.now());
}

/** Lines of `<parent pid> <start ms> <command line>`. */
export function parseWindows(output: string): Shell[] {
  return output.split(/\r?\n/).flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s*(.*)$/.exec(line);
    // the shell's -c script is in double quotes there, so its own " shows as \"
    return match ? [withCommand({ parent: Number(match[1]), started: Number(match[2]) }, match[3].replace(/\\"/g, '"'))] : [];
  });
}

/** Lines of `<parent pid> <elapsed [[dd-]hh:]mm:ss> <command>`. */
export function parsePs(output: string, now: number): Shell[] {
  return output.split(/\r?\n/).flatMap((line) => {
    const match = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!match || !match[3].includes(MARK)) return [];
    const elapsed = parseElapsed(match[2]);
    return elapsed === undefined ? [] : [withCommand({ parent: Number(match[1]), started: now - elapsed }, match[3])];
  });
}

/** Claude Code runs a command as `eval '<command>'`, quoting each ' inside as '"'"' or '\\''. */
function withCommand(shell: Shell, commandLine: string): Shell {
  const match = /eval '((?:[^']|'"'"'|'\\'')*)'/.exec(commandLine);
  return match ? { ...shell, command: match[1].replace(/'"'"'|'\\''/g, "'") } : shell;
}

function parseElapsed(text: string): number | undefined {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(text);
  if (!match) return undefined;
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
}
