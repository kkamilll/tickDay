// Goal rules shared by the server and the browser version: validation, dates and duplicate detection.
(() => {
  const MAX_TEXT = 200;
  const MAX_GOALS = 50_000;

  const invalid = message => Object.assign(new Error(message), { status: 400 });
  // Same format as CURRENT_TIMESTAMP in SQLite (UTC).
  const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

  function cleanText(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw invalid('Goal text is required');
    if (text.length > MAX_TEXT) throw invalid(`Maximum ${MAX_TEXT} characters allowed`);
    return text;
  }

  function cleanDate(value) {
    if (value == null || value === '') return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw invalid('Invalid date format (YYYY-MM-DD)');
    }
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw invalid('Invalid calendar date');
    }
    return value;
  }

  function cleanTimestamp(value) {
    if (value == null) return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)) {
      throw invalid('Invalid timestamp (YYYY-MM-DD HH:MM:SS)');
    }
    cleanDate(value.slice(0, 10));
    return value;
  }

  function cleanDone(value) {
    if (typeof value !== 'boolean') throw invalid('Field "done" must be a boolean');
    return value;
  }

  // Only the text is required; the other fields let imports and undo keep the original state.
  function createGoal(input) {
    if (!input || typeof input !== 'object') throw invalid('Expected a goal object');
    const done = 'done' in input ? cleanDone(input.done) : false;
    return {
      text: cleanText(input.text),
      due_date: cleanDate(input.due_date),
      done,
      created_at: cleanTimestamp(input.created_at) || now(),
      done_at: done ? cleanTimestamp(input.done_at) || now() : null,
    };
  }

  function updateGoal(goal, changes) {
    const done = 'done' in changes ? cleanDone(changes.done) : goal.done;
    return {
      ...goal,
      text: 'text' in changes ? cleanText(changes.text) : goal.text,
      due_date: 'due_date' in changes ? cleanDate(changes.due_date) : goal.due_date,
      done,
      done_at: done ? goal.done_at || now() : null,
    };
  }

  function checkLimit(count) {
    if (count > MAX_GOALS) throw invalid(`Maximum limit of ${MAX_GOALS} goals reached`);
  }

  // Validates a whole backup and returns the goals that are not on the list yet.
  function selectNew(existing, incoming) {
    if (!Array.isArray(incoming)) throw invalid('Expected a list of goals');
    checkLimit(incoming.length);
    const key = g => JSON.stringify([g.text, g.created_at]);
    const known = new Set(existing.map(key));
    const fresh = incoming.map(createGoal).filter(g => !known.has(key(g)));
    checkLimit(existing.length + fresh.length);
    return fresh;
  }

  const api = { createGoal, updateGoal, selectNew, checkLimit };
  if (typeof module === 'object') module.exports = api;
  else globalThis.GoalRules = api;
})();
