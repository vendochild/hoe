const {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
} = require('discord.js');

const EMOJIS = {
  hammer: { id: '1585763826815598723', fallback: '🔨' },
  author: { id: '1585763830590480384', fallback: '👤' },
  reason: { id: '1585763828753240094', fallback: '📄' },
};

async function emojiFor(guild, emoji) {
  const cached = guild.emojis.cache.get(emoji.id);
  if (cached) return cached.toString();

  try {
    const fetched = await guild.emojis.fetch(emoji.id);
    return fetched?.toString() ?? emoji.fallback;
  } catch {
    return emoji.fallback;
  }
}

function getActor(context) {
  return context.user ?? context.author;
}

async function reply(context, payload) {
  if (context.isChatInputCommand?.()) {
    return context.deferred || context.replied
      ? context.editReply(payload)
      : context.reply(payload);
  }
  return context.reply(payload);
}

async function run(context, reasonInput = '') {
  if (context.isChatInputCommand?.() && !context.deferred && !context.replied) {
    await context.deferReply();
  }

  const guild = context.guild;
  const channel = context.channel;
  const actor = getActor(context);
  const member = context.member;

  if (!guild || !channel || !member?.permissions?.has('ManageChannels')) {
    await reply(context, { content: 'Você precisa da permissão Gerenciar Canais para usar este comando.' });
    return;
  }

  if (!channel.isTextBased?.() || !channel.clone || !channel.delete || !channel.setPosition) {
    await reply(context, { content: 'Não é possível recriar este canal.' });
    return;
  }

  const reason = reasonInput.trim().replace(/\s+/g, ' ') || `Nuke executado por <@${actor.id}>`;
  let newChannel;
  try {
    const cloneOptions = {
      name: channel.name,
      reason: `Canal recriado por ${actor.tag ?? actor.username}: ${reason}`,
    };
    for (const key of [
      'rtcRegion',
      'videoQualityMode',
      'defaultAutoArchiveDuration',
      'defaultThreadRateLimitPerUser',
      'defaultSortOrder',
      'defaultForumLayout',
      'defaultReactionEmoji',
    ]) {
      if (channel[key] != null) cloneOptions[key] = channel[key];
    }
    if (channel.availableTags) {
      cloneOptions.availableTags = channel.availableTags.map(({ name, moderated, emojiId, emojiName }) => ({
        name,
        moderated,
        emojiId,
        emojiName,
      }));
    }

    newChannel = await channel.clone(cloneOptions);
    await newChannel.setPosition(channel.position);
    await channel.delete(`Canal substituído por ${actor.tag ?? actor.username}: ${reason}`);
  } catch (error) {
    console.error('Could not recreate channel:', error);
    await reply(context, {
      content: newChannel
        ? `O canal foi clonado em ${newChannel}, mas não foi possível apagar o canal original.`
        : 'Não foi possível recriar este canal. Verifique as permissões do bot.',
    });
    return;
  }

  const [hammer, authorEmoji, reasonEmoji] = await Promise.all([
    emojiFor(guild, EMOJIS.hammer),
    emojiFor(guild, EMOJIS.author),
    emojiFor(guild, EMOJIS.reason),
  ]);
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${hammer} Canal Nukado`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${authorEmoji} Autor: <@${actor.id}>`),
      new TextDisplayBuilder().setContent(`${reasonEmoji} Motivo: ${reason}`),
    );

  await newChannel.send({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], users: [actor.id] },
  });
  if (context.isChatInputCommand?.()) {
    await context.deleteReply().catch((error) => {
      console.error('Could not delete the temporary nuke interaction reply:', error);
    });
  }
}

module.exports = {
  name: 'nuke',
  data: new SlashCommandBuilder()
    .setName('nuke')
    .setDescription('Recria o canal atual.')
    .addStringOption((option) => option
      .setName('motivo')
      .setDescription('Motivo para recriar o canal.')
      .setRequired(false)),
  async execute(context, args = []) {
    const reason = context.isChatInputCommand?.()
      ? context.options.getString('motivo') ?? ''
      : args.join(' ');
    await run(context, reason);
  },
};
