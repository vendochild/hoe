const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require('discord.js');

const PANEL_ROLE_ID = '1584935712992657409';
const EMOJIS = {
  gear: { id: '1585769630985748622', fallback: '⚙️' },
  people: { id: '1585767050771435530', fallback: '👥' },
  marker: { id: '1585769628984938627', fallback: '🪐' },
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

function button(label, customId) {
  return new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(ButtonStyle.Secondary);
}

function row(buttons) {
  return new ActionRowBuilder().addComponents(...buttons);
}

module.exports = {
  name: 'painecall',
  deletesInvocationMessage: true,
  async execute(message, _args, client) {
    if (!message.guild || !message.member?.roles.cache.has(PANEL_ROLE_ID)) return;

    await message.delete().catch(() => {});

    const [gear, people, marker] = await Promise.all([
      emojiFor(message.guild, EMOJIS.gear),
      emojiFor(message.guild, EMOJIS.people),
      emojiFor(message.guild, EMOJIS.marker),
    ]);

    const iconUrl = message.guild.iconURL({ extension: 'png', size: 256 })
      ?? client.user?.displayAvatarURL({ extension: 'png', size: 256 })
      ?? 'https://cdn.discordapp.com/embed/avatars/0.png';
    const header = new SectionBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`${gear} Gerenciamento de Call`),
        new TextDisplayBuilder().setContent('Utilize os botões abaixo para gerenciar sua call.'),
      )
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(iconUrl));

    const container = new ContainerBuilder()
      .setAccentColor(0x9B00FF)
      .addSectionComponents(header)
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`${gear} Configurações Gerais`),
        new TextDisplayBuilder().setContent(
          `${marker} **Limite** — Controla quantas pessoas podem entrar\n`
          + `${marker} **Privar** — Bloqueia o acesso para todos exceto você\n`
          + `${marker} **Desprivar** — Libera o acesso público novamente\n`
          + `${marker} **Ver Dono** — Mostra quem controla a call`,
        ),
      )
      .addActionRowComponents(row([
        button('Limite', 'call_limite'),
        button('Privar', 'call_privar'),
        button('Desprivar', 'call_desprivar'),
        button('Ver Dono', 'call_ver_dono'),
      ]))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`${people} Controle de Participantes`),
        new TextDisplayBuilder().setContent(
          `${marker} **Adicionar** — Permite que alguém entre\n`
          + `${marker} **Remover** — Revoga o acesso concedido\n`
          + `${marker} **Desconectar** — Remove alguém da call\n`
          + `${marker} **Mover** — Move alguém para sua call`,
        ),
      )
      .addActionRowComponents(row([
        button('Adicionar', 'call_adicionar'),
        button('Remover', 'call_remover'),
        button('Desconectar', 'call_desconectar'),
        button('Mover', 'call_mover'),
      ]))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`${gear} Opções Avançadas`),
        new TextDisplayBuilder().setContent(
          `${marker} **Transferir** — Transfere a posse da call\n`
          + `${marker} **Blacklist** — Bloqueia ou libera um membro\n`
          + `${marker} **Salvar Config** — Salva as configurações atuais\n`
          + `${marker} **Usar Config** — Aplica suas configurações salvas`,
        ),
      )
      .addActionRowComponents(row([
        button('Transferir', 'call_transferir'),
        button('Blacklist', 'call_blacklist'),
        button('Salvar Config', 'call_salvar_config'),
        button('Usar Config', 'call_usar_config'),
      ]));

    await message.channel.send({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};
