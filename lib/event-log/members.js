const { appendToTab, appendRowsToTab, getRowsOfTab } = require('../google-sheet/googleSheet.js');

// The first three columns are older than the roster: rows written when somebody was seen in voice have
// only these. The others are only ever added at the end (see docs/specs/derived-tabs.md).
const MEMBER_COLUMNS = ['user_id', 'name', 'updated_utc', 'is_bot', 'joined_utc', 'in_server'];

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

const isTrue = (value) => value === true || String(value).trim().toUpperCase() === 'TRUE';
const isFalse = (value) => value === false || String(value).trim().toUpperCase() === 'FALSE';

/**
 * The sheet may show a date in its own format ("2025/1/5 下午 4:00:00"), so the stored text cannot be
 * compared with the ISO string we wrote. A value we cannot read is taken as unchanged: rewriting
 * every row at every start would be far worse than keeping an old join date.
 */
function sameInstant(cell, iso) {
  if (!cell) return !iso;
  if (!iso) return true;
  const stored = Date.parse(cell);
  return Number.isNaN(stored) || Math.abs(stored - Date.parse(iso)) < 1000;
}

/** What differs between a row that is in the sheet and what the server says about the person */
function changesFor(row, member) {
  const changes = {};
  if (member.name && member.name !== 'Unknown' && row.get('name') !== member.name) changes.name = member.name;
  // A blank cell is written out too, so the column holds TRUE or FALSE everywhere
  const botCell = String(row.get('is_bot') ?? '').trim();
  if (botCell === '' || isTrue(botCell) !== member.isBot) changes.is_bot = member.isBot;
  if (!sameInstant(row.get('joined_utc'), member.joinedAt && member.joinedAt.toISOString())) {
    changes.joined_utc = member.joinedAt.toISOString();
  }
  if (!isTrue(row.get('in_server'))) changes.in_server = true;
  return changes;
}

/**
 * Make the `members` tab list everybody who is on the server, including people who never connected
 * to voice and so appear nowhere else. People who are not on the server any more are kept, marked as
 * gone, so what they did earlier still has a name.
 *
 * Meant to run at every start: when nothing changed it writes nothing. New people go in with one
 * request. It never throws: a failure is reported, and the next sync starts over.
 *
 * @param {Array<{id: string, name: string, isBot: boolean, joinedAt: Date|null}>} roster
 * @param {{markLeft?: boolean}} [options]  false when the list is only part of the server, so that
 *   people who are not in it are not taken as gone
 * @returns {Promise<{added: number, updated: number, left: number}|undefined>} undefined on failure
 */
async function syncRoster(roster, { markLeft = true } = {}) {
  let known;
  const addedIds = [];
  try {
    known = await loadKnown();
    const now = new Date().toISOString();
    const onServer = new Set(roster.map((member) => member.id));

    const toAdd = [];
    const toUpdate = [];
    for (const member of roster) {
      const entry = known.get(member.id);
      if (!entry) {
        toAdd.push(member);
      } else if (entry.row) {
        const changes = changesFor(entry.row, member);
        if (Object.keys(changes).length > 0) toUpdate.push({ entry, changes });
      }
    }
    // Not on the server any more, and not yet marked as gone (a blank cell counts as not marked)
    const leaving = !markLeft ? [] : [...known.entries()]
      .filter(([id, entry]) => !onServer.has(id) && entry.row && !isFalse(entry.row.get('in_server')))
      .map(([, entry]) => entry);

    // Remember the new people first, so somebody seen in voice at the same moment is not added twice
    const placeholders = toAdd.map((member) => {
      const entry = { name: member.name, row: undefined };
      known.set(member.id, entry);
      addedIds.push(member.id);
      return entry;
    });
    if (toAdd.length > 0) {
      const added = await appendRowsToTab('members', MEMBER_COLUMNS, toAdd.map((member) => ({
        user_id: member.id,
        name: member.name,
        updated_utc: now,
        is_bot: member.isBot,
        joined_utc: member.joinedAt ? member.joinedAt.toISOString() : '',
        in_server: true,
      })));
      added.forEach((row, index) => { placeholders[index].row = row; });
    }

    for (const { entry, changes } of toUpdate) {
      Object.entries(changes).forEach(([key, value]) => entry.row.set(key, value));
      entry.row.set('updated_utc', now);
      if (changes.name) entry.name = changes.name;
      await entry.row.save();
    }
    for (const entry of leaving) {
      entry.row.set('in_server', false);
      entry.row.set('updated_utc', now);
      await entry.row.save();
    }

    return { added: toAdd.length, updated: toUpdate.length, left: leaving.length };
  } catch (err) {
    // Forget the people that were assumed to be added, and what the rows in memory were told:
    // the next call reads the sheet again and works from what it really holds
    if (known) addedIds.forEach((id) => known.delete(id));
    loading = null;
    console.error(`[Members] Failed to sync the roster: ${err.message}`);
    return undefined;
  }
}

/**
 * Somebody joined the server: add them, or mark them as being on the server again if they are known.
 * Nobody else in the tab is touched.
 * @param {{id: string, name: string, isBot: boolean, joinedAt: Date|null}} member
 */
async function upsertMember(member) {
  await syncRoster([member], { markLeft: false });
}

/**
 * Somebody left the server: keep their row and mark it as gone. It never throws.
 * @param {string} userId
 */
async function markMemberLeft(userId) {
  try {
    const known = await loadKnown();
    const entry = known.get(userId);
    if (!entry || !entry.row || isFalse(entry.row.get('in_server'))) return;

    entry.row.set('in_server', false);
    entry.row.set('updated_utc', new Date().toISOString());
    await entry.row.save();
  } catch (err) {
    loading = null; // the row in memory was changed but not saved: read the sheet again next time
    console.error(`[Members] Failed to mark a member as gone: ${err.message}`);
  }
}

module.exports = { trackMember, syncRoster, upsertMember, markMemberLeft, MEMBER_COLUMNS };
