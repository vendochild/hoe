const callStore = require('../utils/callStore');
const callPanelHandler = require('../handlers/callPanelHandler');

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

    for (const call of await callStore.getCalls()) {
      const guild = client.guilds.cache.get(call.guildId);
      if (!guild) continue;

      try {
        const channel = guild.channels.cache.get(call.channelId)
          ?? await guild.channels.fetch(call.channelId);
        if (!channel) {
          await callStore.clearCall(call.channelId);
          continue;
        }
        if (channel.members.has(call.ownerId)) continue;

        await callPanelHandler.restoreSnapshot(
          channel,
          call,
          `Restoring call ${call.channelId} because owner ${call.ownerId} is no longer connected`,
        );
        console.log(`Restored voice channel ${call.channelId} after bot startup.`);
      } catch (error) {
        console.error(`Could not restore stale voice call ${call.channelId}:`, error);
      }
    }
  },
};
