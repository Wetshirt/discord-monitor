const { upsertMember } = require('../lib/event-log/members.js');
const { toRosterMember } = require('../lib/event-log/roster.js');

// Somebody joined the server: they go into the members tab at once, even if they never connect to voice
module.exports = async (member) => {
  await upsertMember(toRosterMember(member));
};
