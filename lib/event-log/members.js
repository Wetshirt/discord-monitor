const { appendToTab, getRowsOfTab } = require('../google-sheet/googleSheet.js');

const MEMBER_COLUMNS = ['user_id', 'name', 'updated_utc'];

// userId -> { name, row }. Read from the sheet once, then kept up to date in memory, so that
// following a member costs a request only when somebody is new or has changed their name.
let loading = null;

function loadKnown() {
  if (!loading) {
    loading = (async () => {
      const rows = await getRowsOfTab('members', MEMBER_COLUMNS);
      return new Map(rows.map((row) => [row.get('user_id'), { name: row.get('name'), row }]));
    })();
    // A failed read must not be remembered, so the next call tries again
    loading.catch(() => { loading = null; });
  }
  return loading;
}

/**
 * Keep the `members` tab (user id -> latest name) up to date. It never throws: a lost update is
 * only reported, and the next call for the member tries again.
 *
 * @param {string} userId
 * @param {string} [name]  a missing name, or 'Unknown', is ignored so it cannot overwrite a good one
 */
async function trackMember(userId, name) {
  if (!userId || !name || name === 'Unknown') return;

  let known;
  let before;
  try {
    known = await loadKnown();
    before = known.get(userId);
    const updatedAt = new Date().toISOString();

    if (!before) {
      // Remember first, so members seen at the same moment are not added twice
      const entry = { name, row: undefined };
      known.set(userId, entry);
      entry.row = await appendToTab('members', MEMBER_COLUMNS, { user_id: userId, name, updated_utc: updatedAt });
    } else if (before.name !== name && before.row) {
      before.name = name;
      before.row.set('name', name);
      before.row.set('updated_utc', updatedAt);
      await before.row.save();
    }
  } catch (err) {
    // Forget what was assumed, so the next call tries again
    if (known) {
      if (before) before.name = undefined;
      else known.delete(userId);
    }
    console.error(`[Members] Failed to update the members tab: ${err.message}`);
  }
}

module.exports = { trackMember, MEMBER_COLUMNS };
