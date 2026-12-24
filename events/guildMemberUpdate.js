const BOOST_ROLE_ID = '1584935695586304070';

async function reportError(guild, message, error) {
  console.error(message, error);
  const channelId = process.env.LOG_CHANNEL_ID;
  if (!channelId) return;

  try {
    const channel = await guild.client.channels.fetch(channelId);
    if (channel?.isTextBased()) {
      await channel.send(`${message}: ${error.message}`);
    } else {
      console.error(`Configured log channel ${channelId} is not text-based.`);
    }
  } catch (logError) {
    console.error(`Could not write to log channel ${channelId}:`, logError);
  }
}

module.exports = {
  name: 'guildMemberUpdate',
  async execute(client, oldMember, newMember) {
    client.boostRoleMembers ??= new Set();
    const memberKey = `${newMember.guild.id}:${newMember.id}`;
    if (newMember.roles.cache.has(BOOST_ROLE_ID)) {
      client.boostRoleMembers.add(memberKey);
    } else {
      client.boostRoleMembers.delete(memberKey);
    }

    const startedBoosting = !oldMember.premiumSince && Boolean(newMember.premiumSince);
    const stoppedBoosting = Boolean(oldMember.premiumSince) && !newMember.premiumSince;
    if (!startedBoosting && !stoppedBoosting) return;

    try {
      const role = newMember.guild.roles.cache.get(BOOST_ROLE_ID)
        ?? await newMember.guild.roles.fetch(BOOST_ROLE_ID);

      if (!role) {
        await reportError(newMember.guild, `Boost role ${BOOST_ROLE_ID} was not found`, new Error('Role does not exist.'));
        return;
      }

      if (startedBoosting && !newMember.roles.cache.has(BOOST_ROLE_ID)) {
        await newMember.roles.add(role, 'Automatic role for server boosting');
        client.boostRoleMembers.add(memberKey);
      } else if (stoppedBoosting && newMember.roles.cache.has(BOOST_ROLE_ID)) {
        await newMember.roles.remove(role, 'Removed automatic boost role after boosting stopped');
        client.boostRoleMembers.delete(memberKey);
      }
    } catch (error) {
      await reportError(newMember.guild, `Could not update boost role for ${newMember.user.tag}`, error);
    }
  },
};
