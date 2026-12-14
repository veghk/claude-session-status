(function () {
  const vscode = acquireVsCodeApi();

  const LABELS = {
    permission: 'Needs permission',
    input: 'Needs input',
    working: 'Working',
    failed: 'Failed',
    idle: 'Idle',
    done: 'Done',
    stopped: 'Stopped',
    inactive: 'Not started',
  };

  const list = document.getElementById('sessions');
  const empty = document.getElementById('empty');
  const banner = document.getElementById('banner');
  const rows = new Map();
  let sessions = [];
  let loaded = false;

  window.addEventListener('message', (event) => {
    const message = event.data;
    if (message.type !== 'update') return;
    sessions = message.sessions;
    loaded = true;
    banner.textContent = message.error ? `Could not read the sessions: ${message.error}` : '';
    banner.hidden = !message.error;
    render();
  });

  list.addEventListener('click', (event) => {
    const row = event.target.closest('li');
    if (row) vscode.postMessage({ type: 'open', id: row.dataset.id });
  });

  list.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('li')) {
      vscode.postMessage({ type: 'open', id: event.target.dataset.id });
    }
  });

  setInterval(render, 30_000);
  vscode.postMessage({ type: 'ready' });

  // updates rows in place, so a click is not lost to a re-render
  function render() {
    const ids = new Set(sessions.map((s) => s.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.remove();
        rows.delete(id);
      }
    }
    sessions.forEach((session, index) => {
      const row = rows.get(session.id) ?? createRow(session.id);
      fillRow(row, session);
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
    });
    empty.hidden = !loaded || sessions.length > 0;
  }

  function createRow(id) {
    const row = element('li', 'session');
    row.dataset.id = id;
    row.tabIndex = 0;
    const text = element('div', 'text');
    text.append(element('div', 'title'), element('div', 'path'));
    const status = element('div', 'status');
    status.append(element('div', 'label'), element('div', 'tasks'));
    row.append(element('span', 'dot'), text, status, element('span', 'age'));
    rows.set(id, row);
    return row;
  }

  function fillRow(row, session) {
    row.className = `session state-${session.state}`;
    row.title = [session.cwd, ...(session.background ?? []).map((line) => `• ${clip(line, 120)}`)].join('\n');
    setText(row, '.title', session.title);
    setText(row, '.path', session.tabOnly ? 'open the tab to start it' : shortPath(session.cwd));
    setText(row, '.label', LABELS[session.state] ?? session.state);
    setText(row, '.tasks', [count(session.tasks, 'task'), count(session.agents, 'agent')].filter(Boolean).join(' · '));
    setText(row, '.age', session.tabOnly ? '' : age(session.since));
  }

  function clip(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  function count(n, noun) {
    return n ? `${n} ${noun}${n === 1 ? '' : 's'}` : '';
  }

  function setText(row, selector, text) {
    const node = row.querySelector(selector);
    if (node.textContent !== text) node.textContent = text;
  }

  function element(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  function shortPath(cwd) {
    return cwd.split(/[\\/]+/).filter(Boolean).slice(-2).join('/');
  }

  function age(since) {
    const minutes = Math.floor((Date.now() - since) / 60_000);
    if (minutes < 1) return 'now';
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
  }
})();
