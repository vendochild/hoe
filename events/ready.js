module.exports = {
  name: 'ready',
  once: true,
  async execute(client) {
    console.log(`Logged in as ${client.user.tag}.`);
    client.boostRoleMembers = new Set();

    for (const guild of client.guilds.cache.values()) {
      try {
        const members = await guild.members.fetch();
        for (const member of members.values()) {
          if (member.roles.cache.has('1584935695586304070')) {
            client.boostRoleMembers.add(`${guild.id}:${member.id}`);
          }
        }
      } catch (error) {
        console.error(`Could not cache members for ${guild.name} (${guild.id}):`, error);
      }
    }
  },
};
