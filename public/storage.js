// Where goals are kept. Every store has the same methods, so the interface does not care which one is used:
//   list()             -> goals
//   create(goal)       -> created goal
//   update(id, fields) -> updated goal
//   remove(id)
//   clearDone()
//   importAll(goals)   -> { imported, skipped }
// The store is chosen by <meta name="storage"> in index.html.
(() => {
  // Node.js server with SQLite (server.js).
  function serverStore() {
    async function request(method, path = '', body) {
      let res;
      try {
        res = await fetch('/api/goals' + path, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : {},
          body: body && JSON.stringify(body),
        });
      } catch {
        throw new Error('Cannot reach server');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    }
    return {
      list: () => request('GET'),
      create: goal => request('POST', '', goal),
      update: (id, fields) => request('PATCH', `/${id}`, fields),
      remove: id => request('DELETE', `/${id}`),
      clearDone: () => request('DELETE'),
      importAll: goals => request('POST', '/import', { goals }),
    };
  }

  // This browser only (localStorage), used on GitHub Pages.
  function browserStore(rules = globalThis.GoalRules, storage = globalThis.localStorage) {
    const KEY = 'tickday_goals';

    // Read on every call, so several open tabs do not overwrite each other.
    function read() {
      const raw = storage.getItem(KEY);
      if (!raw) return { nextId: 1, goals: [] };
      try {
        const data = JSON.parse(raw);
        if (Array.isArray(data.goals) && Number.isInteger(data.nextId)) return data;
      } catch {}
      throw new Error('Goals saved in this browser are damaged');
    }

    function write(data) {
      try {
        storage.setItem(KEY, JSON.stringify(data));
      } catch {
        throw new Error('Browser storage is full or blocked');
      }
    }

    function add(data, goal) {
      const created = { id: data.nextId++, ...goal };
      data.goals.push(created);
      return created;
    }

    return {
      async list() {
        return read().goals;
      },
      async create(input) {
        const data = read();
        rules.checkLimit(data.goals.length + 1);
        const goal = add(data, rules.createGoal(input));
        write(data);
        return goal;
      },
      async update(id, fields) {
        const data = read();
        const index = data.goals.findIndex(g => g.id === id);
        if (index === -1) throw new Error('Goal not found');
        data.goals[index] = rules.updateGoal(data.goals[index], fields);
        write(data);
        return data.goals[index];
      },
      async remove(id) {
        const data = read();
        data.goals = data.goals.filter(g => g.id !== id);
        write(data);
      },
      async clearDone() {
        const data = read();
        data.goals = data.goals.filter(g => !g.done);
        write(data);
      },
      async importAll(goals) {
        const data = read();
        const fresh = rules.selectNew(data.goals, goals);
        fresh.forEach(goal => add(data, goal));
        write(data);
        return { imported: fresh.length, skipped: goals.length - fresh.length };
      },
    };
  }

  const stores = { server: serverStore, browser: browserStore };
  if (typeof module === 'object') module.exports = stores;
  else globalThis.GoalStores = stores;
})();
