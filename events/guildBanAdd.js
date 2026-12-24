const {
  AuditLogEvent,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require('discord.js');

const BOOST_ROLE_ID = '1584935695586304070';
const EXEMPT_ROLE_ID = '1585743608277893264';
const EMOJI_ID = '1585751645273194496';
const ACCENT_COLOR = 0xE06C65;
const DEDUPE_WINDOW_MS = 30_000;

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

async function findBanExecutor(guild, targetId) {
  try {
    const auditLogs = await guild.fetchAuditLogs({
      type: AuditLogEvent.MemberBanAdd,
      limit: 10,
    });

    const now = Date.now();
    const entry = auditLogs.entries.find((candidate) => (
      candidate.target?.id === targetId
      && now - candidate.createdTimestamp <= DEDUPE_WINDOW_MS
    ));

    return entry?.executor ?? null;
  } catch (error) {
    await reportError(guild, `Could not inspect audit logs for ban of ${targetId}`, error);
    return null;
  }
}

async function buildAlert(guild, executor) {
  const emoji = guild.emojis.cache.get(EMOJI_ID)
    ?? await guild.emojis.fetch(EMOJI_ID).catch(() => null);
  const emojiText = emoji ? emoji.toString() : '⚠️';
  const requestedBy = executor?.globalName ?? executor?.username ?? 'Desconhecido';
  const avatarUrl = executor?.displayAvatarURL({ extension: 'png', size: 128 })
    ?? guild.client.user.displayAvatarURL({ extension: 'png', size: 128 });
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());

  return new ContainerBuilder()
    .setAccentColor(ACCENT_COLOR)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `${emojiText} | Você não pode banir um booster do servidor.`,
          ),
        )
        .setThumbnailAccessory(
          new ThumbnailBuilder().setURL(avatarUrl),
        ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`Requested by ${requestedBy} | Hoje às ${time}`),
    );
}

module.exports = {
  name: 'guildBanAdd',
  async execute(client, ban) {
    const guild = ban.guild;
    const targetId = ban.user.id;
    const targetMember = guild.members.cache.get(targetId);
    const actionKey = `${guild.id}:${targetId}`;
    const hasBoostRole = targetMember?.roles.cache.has(BOOST_ROLE_ID)
      || client.boostRoleMembers?.has(actionKey);
    if (!hasBoostRole) return;

    client.antibanInProgress ??= new Set();
    if (client.antibanInProgress.has(actionKey)) return;
    client.antibanInProgress.add(actionKey);

    try {
      const executor = await findBanExecutor(guild, targetId);
      let executorMember = null;
      if (executor) {
        try {
          executorMember = await guild.members.fetch(executor.id);
        } catch (error) {
          console.error(`Could not fetch ban executor ${executor.id}:`, error);
        }
      }

      if (executorMember?.roles.cache.has(EXEMPT_ROLE_ID)) return;

      try {
        await guild.members.unban(targetId, 'Antiban: reverting a ban against a server booster');
      } catch (error) {
        await reportError(guild, `Could not revert the ban of booster ${targetId}`, error);
        return;
      }

      client.recentAntibanAlerts ??= new Map();
      const now = Date.now();
      for (const [key, timestamp] of client.recentAntibanAlerts) {
        if (now - timestamp > DEDUPE_WINDOW_MS) {
          client.recentAntibanAlerts.delete(key);
        }
      }
      if (client.recentAntibanAlerts.has(actionKey)) return;

      const channelId = process.env.ANTIBAN_ALERT_CHANNEL_ID || process.env.LOG_CHANNEL_ID;
      if (!channelId) {
        console.error('No antiban alert or log channel is configured.');
        return;
      }

      try {
        const channel = await client.channels.fetch(channelId);
        if (!channel?.isTextBased()) {
          console.error(`Antiban alert channel ${channelId} is not text-based.`);
          return;
        }

        await channel.send({
          components: [await buildAlert(guild, executor)],
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: { parse: [] },
        });
        client.recentAntibanAlerts.set(actionKey, now);
      } catch (error) {
        await reportError(guild, `Could not send antiban alert to channel ${channelId}`, error);
      }
    } finally {
      client.antibanInProgress.delete(actionKey);
      client.boostRoleMembers?.delete(actionKey);
    }
  },
};
