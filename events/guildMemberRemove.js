const { markMemberLeft } = require('../lib/event-log/members.js');

// Somebody left the server: kept in the members tab, marked as gone. Only the id is needed, which
// Discord always gives, even for a member it only knows partly.
module.exports = async (member) => {
  await markMemberLeft(member.id);
};
