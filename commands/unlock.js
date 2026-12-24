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
    await context.deferReply({ flags: MessageFlags.IsComponentsV2 });
  }

  const guild = context.guild;
  const channel = context.channel;
  const actor = getActor(context);
  const member = context.member;

  if (!guild || !channel || !member?.permissions?.has('ManageChannels')) {
    await reply(context, { content: 'Você precisa da permissão Gerenciar Canais para usar este comando.' });
    return;
  }

  if (!channel.permissionOverwrites?.edit) {
    await reply(context, { content: 'Não é possível destrancar este canal.' });
    return;
  }

  const reason = reasonInput.trim().replace(/\s+/g, ' ') || `Destrancado por <@${actor.id}>`;
  try {
    await channel.permissionOverwrites.edit(guild.roles.everyone, {
      SendMessages: true,
    }, { reason: `Canal destrancado por ${actor.tag ?? actor.username}: ${reason}` });
  } catch (error) {
    console.error('Could not unlock channel:', error);
    await reply(context, { content: 'Não foi possível destrancar este canal. Verifique as permissões do bot e a hierarquia.' });
    return;
  }

  const [hammer, authorEmoji, reasonEmoji] = await Promise.all([
    emojiFor(guild, EMOJIS.hammer),
    emojiFor(guild, EMOJIS.author),
    emojiFor(guild, EMOJIS.reason),
  ]);
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${hammer} Canal Destrancado`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${authorEmoji} Autor: <@${actor.id}>`),
      new TextDisplayBuilder().setContent(`${reasonEmoji} Motivo: ${reason}`),
    );

  await reply(context, {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], users: [actor.id] },
  });
}

module.exports = {
  name: 'unlock',
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Destranca o canal atual.')
    .addStringOption((option) => option
      .setName('motivo')
      .setDescription('Motivo para destrancar o canal.')
      .setRequired(false)),
  async execute(context, args = []) {
    const reason = context.isChatInputCommand?.()
      ? context.options.getString('motivo') ?? ''
      : args.join(' ');
    await run(context, reason);
  },
};
