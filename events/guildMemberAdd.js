const AUTO_ROLE_ID = '1584935749130911815';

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
  name: 'guildMemberAdd',
  async execute(client, member) {
    client.boostRoleMembers?.delete(`${member.guild.id}:${member.id}`);

    try {
      const role = member.guild.roles.cache.get(AUTO_ROLE_ID)
        ?? await member.guild.roles.fetch(AUTO_ROLE_ID);

      if (!role) {
        await reportError(member.guild, `Automatic join role ${AUTO_ROLE_ID} was not found`, new Error('Role does not exist.'));
        return;
      }

      await member.roles.add(role, 'Automatic role on server join');
    } catch (error) {
      await reportError(member.guild, `Could not assign automatic join role to ${member.user.tag}`, error);
    }
  },
};
