const {
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
} = require('discord.js');
const castigoLimits = require('../utils/castigoLimits');

const DEFAULT_DURATION_MS = 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;
const EMOJIS = {
  lock: { id: '1585767048624087110', fallback: '🔒' },
  member: { id: '1585767050771435530', fallback: '👤' },
  duration: { id: '1585761670649880756', fallback: '🕒' },
  uses: { id: '1585767524426059860', fallback: '#' },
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

function parseDuration(input) {
  if (!input) return { milliseconds: DEFAULT_DURATION_MS, label: '1 hora' };

  const match = input.match(/^([1-9]\d*)(m|h|d)$/i);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const unitMs = { m: 60_000, h: 3_600_000, d: 86_400_000 }[unit];
  const milliseconds = amount * unitMs;
  if (!Number.isSafeInteger(milliseconds) || milliseconds > MAX_TIMEOUT_MS) return null;

  let label;
  if (unit === 'm') label = `${amount} ${amount === 1 ? 'minuto' : 'minutos'}`;
  if (unit === 'h') label = `${amount} ${amount === 1 ? 'hora' : 'horas'}`;
  if (unit === 'd') label = `${amount} ${amount === 1 ? 'dia' : 'dias'}`;
  return { milliseconds, label };
}

function formatResetTime(remainingMs) {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
}

function getActor(context) {
  return context.user ?? context.author;
}

function errorPanel(content) {
  return new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(content),
  );
}

async function respond(context, content) {
  if (context.isChatInputCommand?.()) {
    const payload = {
      components: [errorPanel(content)],
      flags: MessageFlags.IsComponentsV2,
    };
    return context.deferred || context.replied
      ? context.editReply(payload)
      : context.reply(payload);
  }
  return context.channel.send({ content });
}

async function resolveTarget(context, targetInput) {
  if (context.isChatInputCommand?.()) {
    const user = context.options.getUser('usuario', true);
    return context.guild.members.cache.get(user.id)
      ?? context.guild.members.fetch(user.id).catch((error) => {
        if (error.code === 10007) return null;
        throw error;
      });
  }

  const mentionedMember = context.mentions?.members?.first();
  if (mentionedMember && (!targetInput || targetInput.includes(mentionedMember.id))) {
    return mentionedMember;
  }

  const userId = targetInput?.match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/)?.slice(1).find(Boolean);
  if (!userId) return null;

  return context.guild.members.cache.get(userId)
    ?? context.guild.members.fetch(userId).catch((error) => {
      if (error.code === 10007) return null;
      throw error;
    });
}

function buildSuccessPanel({ emojis, target, actor, duration, uses, timestamp }) {
  const date = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(timestamp);

  return new ContainerBuilder()
    .setAccentColor(0xFFFFFF)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${emojis.lock} Castigo Aplicado`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${emojis.member} Membro: <@${target.id}>`),
      new TextDisplayBuilder().setContent(target.user.username),
      new TextDisplayBuilder().setContent(`${emojis.member} Aplicado por: <@${actor.id}>`),
      new TextDisplayBuilder().setContent(`${emojis.duration} Duração: ${duration}`),
      new TextDisplayBuilder().setContent(
        `${emojis.uses} Usos: ${uses.count}/${castigoLimits.LIMIT} — reseta em ${formatResetTime(uses.remainingMs)}`,
      ),
    )
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(date));
}

async function run(context, args, client) {
  const isSlash = Boolean(context.isChatInputCommand?.());
  if (isSlash && !context.deferred && !context.replied) {
    await context.deferReply({ flags: MessageFlags.IsComponentsV2 });
  }

  const guild = context.guild;
  const actor = getActor(context);
  const issuer = context.member;
  if (!guild || !actor || !issuer) {
    await respond(context, 'Este comando só pode ser usado em um servidor.');
    return;
  }

  if (!issuer.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    await respond(context, 'Você precisa da permissão Moderar Membros para aplicar castigos.');
    return;
  }

  let targetInput;
  let durationInput;
  if (isSlash) {
    durationInput = context.options.getString('duracao') ?? '';
  } else {
    const parts = args.join(' ').trim().split(/\s+/).filter(Boolean);
    [targetInput, durationInput] = parts;
    if (parts.length > 2) {
      await respond(context, 'Uso: `h!castigo @usuario/ID [5m|10m|30m|1h|2h|1d]`.');
      return;
    }
  }

  const duration = parseDuration(durationInput);
  if (!duration) {
    await respond(context, 'Duração inválida. Use minutos (m), horas (h) ou dias (d), até 28 dias.');
    return;
  }

  let target;
  try {
    target = await resolveTarget(context, targetInput);
  } catch (error) {
    console.error('Could not resolve castigo target:', error);
    await respond(context, 'Não foi possível buscar esse membro. Tente novamente.');
    return;
  }
  if (!target) {
    await respond(context, 'Membro não encontrado. Informe uma menção ou ID de usuário válido do servidor.');
    return;
  }

  const botMember = guild.members.me ?? await guild.members.fetchMe();
  if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    await respond(context, 'O bot precisa da permissão Moderar Membros para aplicar castigos.');
    return;
  }
  if (target.id === guild.ownerId || target.id === client.user.id) {
    await respond(context, 'Esse membro não pode receber castigo.');
    return;
  }
  if (target.permissions.has(PermissionFlagsBits.Administrator)) {
    await respond(context, 'Membros com Administrador não podem receber castigo.');
    return;
  }
  if (
    actor.id !== guild.ownerId
    && target.roles.highest.comparePositionTo(issuer.roles.highest) >= 0
  ) {
    await respond(context, 'Você não pode aplicar castigo em alguém com cargo igual ou superior ao seu.');
    return;
  }
  if (botMember.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    await respond(context, 'O cargo mais alto do bot precisa estar acima do cargo do membro.');
    return;
  }

  let uses;
  try {
    uses = await castigoLimits.consume(actor.id);
  } catch (error) {
    console.error('Could not persist castigo usage limit:', error);
    await respond(context, 'Não foi possível verificar o limite de usos agora. Nenhum castigo foi aplicado.');
    return;
  }
  if (!uses.allowed) {
    await respond(
      context,
      `Limite de castigos atingido (${uses.count}/${castigoLimits.LIMIT}). Tente novamente em ${formatResetTime(uses.remainingMs)}.`,
    );
    return;
  }

  try {
    await target.timeout(
      duration.milliseconds,
      `Castigo aplicado por ${actor.tag ?? actor.username} (${actor.id})`,
    );
  } catch (error) {
    console.error('Could not apply member timeout:', error);
    await respond(context, 'Não foi possível aplicar o castigo. Verifique as permissões e hierarquia de cargos do bot.');
    return;
  }

  const emojis = Object.fromEntries(await Promise.all(
    Object.entries(EMOJIS).map(async ([name, value]) => [name, await emojiFor(guild, value)]),
  ));
  const panel = buildSuccessPanel({
    emojis,
    target,
    actor,
    duration: duration.label,
    uses,
    timestamp: new Date(),
  });
  const payload = {
    components: [panel],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], users: [target.id, actor.id] },
  };

  if (isSlash) {
    await context.editReply(payload);
  } else {
    await context.channel.send(payload);
  }
}

module.exports = {
  name: 'castigo',
  data: new SlashCommandBuilder()
    .setName('castigo')
    .setDescription('Aplica um castigo temporário a um membro.')
    .addUserOption((option) => option
      .setName('usuario')
      .setDescription('Membro que receberá o castigo.')
      .setRequired(true))
    .addStringOption((option) => option
      .setName('duracao')
      .setDescription('Duração do castigo (padrão: 1h).')
      .setRequired(false)
      .addChoices(
        { name: '5 minutos', value: '5m' },
        { name: '10 minutos', value: '10m' },
        { name: '30 minutos', value: '30m' },
        { name: '1 hora', value: '1h' },
        { name: '6 horas', value: '6h' },
        { name: '12 horas', value: '12h' },
        { name: '24 horas', value: '24h' },
      )),
  async execute(context, args = [], client) {
    await run(context, args, client);
  },
};
