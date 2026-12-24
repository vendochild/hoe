const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} = require('discord.js');
const callStore = require('../utils/callStore');

const PANEL_ROLE_ID = '1584935712992657409';
const PRIVATE_FLAGS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
];
const OWNER_FLAGS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
];

function isAuthorized(member) {
  return member.roles.cache.has(PANEL_ROLE_ID)
    || member.permissions.has(PermissionFlagsBits.ManageChannels)
    || member.permissions.has(PermissionFlagsBits.Administrator);
}

async function reply(interaction, content, components = []) {
  const payload = { content, components, ephemeral: true };
  if (interaction.deferred || interaction.replied) {
    return interaction.editReply(payload);
  }
  return interaction.reply(payload);
}

async function defer(interaction) {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true });
  }
}

async function getMember(interaction) {
  if (interaction.member?.roles?.cache) return interaction.member;
  return interaction.guild.members.cache.get(interaction.user.id)
    ?? interaction.guild.members.fetch(interaction.user.id);
}

function captureSnapshot(channel) {
  return {
    userLimit: channel.userLimit,
    bitrate: channel.bitrate,
    rtcRegion: channel.rtcRegion,
    permissionOverwrites: channel.permissionOverwrites.cache.map((overwrite) => ({
      id: overwrite.id,
      type: overwrite.type,
      allow: overwrite.allow.bitfield.toString(),
      deny: overwrite.deny.bitfield.toString(),
    })),
  };
}

async function restoreSnapshot(channel, call, reason = 'Call owner left; restoring original channel settings') {
  const snapshot = call?.snapshot;
  if (!snapshot) throw new TypeError(`Call ${channel.id} has no restorable snapshot.`);

  await channel.permissionOverwrites.set(
    snapshot.permissionOverwrites.map((overwrite) => ({
      id: overwrite.id,
      type: overwrite.type,
      allow: BigInt(overwrite.allow),
      deny: BigInt(overwrite.deny),
    })),
    reason,
  );
  await channel.edit({
    userLimit: snapshot.userLimit,
    bitrate: snapshot.bitrate,
    rtcRegion: snapshot.rtcRegion,
    reason,
  });
  await callStore.clearCall(channel.id);
}

async function getPrivateContext(interaction, channelId) {
  const guild = interaction.guild;
  if (!guild) throw new Error('Use este botão dentro de um servidor.');

  const member = await getMember(interaction);
  const currentChannelId = member.voice.channelId;
  const requestedChannelId = channelId ?? currentChannelId;
  if (!currentChannelId || currentChannelId !== requestedChannelId) {
    throw new Error('Entre na call que deseja gerenciar antes de usar este botão.');
  }

  const channel = guild.channels.cache.get(requestedChannelId);
  if (!channel?.isVoiceBased?.()) {
    throw new Error('Não foi possível encontrar sua call de voz atual.');
  }

  let call = await callStore.getCall(channel.id);
  if (call && !channel.members.has(call.ownerId)) {
    await restoreSnapshot(channel, call);
    call = null;
  }

  return { guild, member, channel, call };
}

function requireOwnerOrAuthorized(member, call) {
  if (!call) throw new Error('A call ainda é pública. Clique em Privar primeiro.');
  if (call.ownerId !== member.id && !isAuthorized(member)) {
    throw new Error('Somente o dono da call ou um administrador pode usar este controle.');
  }
}

function toOverwriteData(channel, ownerId, allowedUserIds, blacklistedUserIds) {
  const allowed = new Set(allowedUserIds);
  const blacklisted = new Set(blacklistedUserIds);
  const botId = channel.guild.members.me?.id ?? channel.client?.user?.id;
  const overwrites = channel.permissionOverwrites.cache.map((overwrite) => {
    const allow = new PermissionsBitField(overwrite.allow.bitfield);
    const deny = new PermissionsBitField(overwrite.deny.bitfield);
    const isOwner = overwrite.type === OverwriteType.Member && overwrite.id === ownerId;
    const isBot = overwrite.type === OverwriteType.Member && overwrite.id === botId;
    const isBlacklisted = overwrite.type === OverwriteType.Member
      && overwrite.id !== ownerId
      && overwrite.id !== botId
      && blacklisted.has(overwrite.id);
    const isAllowed = overwrite.type === OverwriteType.Member
      && allowed.has(overwrite.id)
      && !isBlacklisted;

    allow.remove(PRIVATE_FLAGS);
    if (isOwner || isBot || isAllowed) {
      deny.remove(PRIVATE_FLAGS);
      allow.add(PRIVATE_FLAGS);
    } else {
      deny.add(PRIVATE_FLAGS);
    }

    if (isOwner) {
      deny.remove(PermissionFlagsBits.Speak);
      allow.add(OWNER_FLAGS);
    } else if (isBlacklisted) {
      deny.add(PRIVATE_FLAGS);
    }

    return {
      id: overwrite.id,
      type: overwrite.type,
      allow: allow.bitfield,
      deny: deny.bitfield,
    };
  });

  if (!channel.permissionOverwrites.cache.has(channel.guild.roles.everyone.id)) {
    overwrites.push({
      id: channel.guild.roles.everyone.id,
      type: OverwriteType.Role,
      allow: 0n,
      deny: BigInt(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.Connect),
    });
  }

  const ownerOverwrite = overwrites.find((overwrite) => (
    overwrite.type === OverwriteType.Member && overwrite.id === ownerId
  ));
  if (ownerOverwrite) {
    const allow = new PermissionsBitField(ownerOverwrite.allow);
    const deny = new PermissionsBitField(ownerOverwrite.deny);
    deny.remove(OWNER_FLAGS);
    allow.add(OWNER_FLAGS);
    ownerOverwrite.allow = allow.bitfield;
    ownerOverwrite.deny = deny.bitfield;
  } else {
    overwrites.push({
      id: ownerId,
      type: OverwriteType.Member,
      allow: BigInt(OWNER_FLAGS.reduce((all, flag) => all | flag, 0n)),
      deny: 0n,
    });
  }

  if (
    botId
    && !overwrites.some((overwrite) => (
      overwrite.type === OverwriteType.Member && overwrite.id === botId
    ))
  ) {
    overwrites.push({
      id: botId,
      type: OverwriteType.Member,
      allow: BigInt(PRIVATE_FLAGS.reduce((all, flag) => all | flag, 0n)),
      deny: 0n,
    });
  }

  for (const userId of allowed) {
    if (blacklisted.has(userId) || overwrites.some((overwrite) => (
      overwrite.type === OverwriteType.Member && overwrite.id === userId
    ))) {
      continue;
    }
    overwrites.push({
      id: userId,
      type: OverwriteType.Member,
      allow: BigInt(PRIVATE_FLAGS.reduce((all, flag) => all | flag, 0n)),
      deny: 0n,
    });
  }
  for (const userId of blacklisted) {
    if (overwrites.some((overwrite) => (
      overwrite.type === OverwriteType.Member && overwrite.id === userId
    ))) {
      continue;
    }
    overwrites.push({
      id: userId,
      type: OverwriteType.Member,
      allow: 0n,
      deny: BigInt(PRIVATE_FLAGS.reduce((all, flag) => all | flag, 0n)),
    });
  }

  return overwrites;
}

async function applyPrivatePermissions(channel, call) {
  await channel.permissionOverwrites.set(
    toOverwriteData(
      channel,
      call.ownerId,
      call.allowedUserIds ?? [],
      call.blacklistedUserIds ?? [],
    ),
    `Private call controls updated by owner ${call.ownerId}`,
  );
}

async function setCallAndApply(channel, oldCall, newCall, apply) {
  await callStore.setCall(channel.id, newCall);
  try {
    await apply();
  } catch (error) {
    await callStore.setCall(channel.id, oldCall);
    throw error;
  }
}

function configForCall(channel, call) {
  return {
    userLimit: channel.userLimit,
    bitrate: channel.bitrate,
    rtcRegion: channel.rtcRegion,
    allowedUserIds: [...(call.allowedUserIds ?? [])],
    blacklistedUserIds: [...(call.blacklistedUserIds ?? [])],
  };
}

async function applyConfig(channel, call, config) {
  const nextCall = {
    ...call,
    userLimit: config.userLimit,
    allowedUserIds: [...(config.allowedUserIds ?? [])],
    blacklistedUserIds: [...(config.blacklistedUserIds ?? [])],
  };

  await setCallAndApply(channel, call, nextCall, async () => {
    await channel.edit({
      userLimit: config.userLimit,
      bitrate: config.bitrate,
      rtcRegion: config.rtcRegion,
      reason: `Applying saved call configuration for ${call.ownerId}`,
    });
    await applyPrivatePermissions(channel, nextCall);
  });
}

function userSelect(action, channelId, placeholder) {
  const select = new UserSelectMenuBuilder()
    .setCustomId(`call_select:${action}:${channelId}`)
    .setPlaceholder(placeholder)
    .setMinValues(1)
    .setMaxValues(1);
  return new ActionRowBuilder().addComponents(select);
}

async function showUserSelect(interaction, action, channelId, placeholder) {
  const payload = {
    content: placeholder,
    components: [userSelect(action, channelId, placeholder)],
    ephemeral: true,
  };
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
}

async function handlePrivate(interaction) {
  await defer(interaction);
  const { member, channel } = await getPrivateContext(interaction);
  let existing = await callStore.getCall(channel.id);

  if (existing && channel.members.has(existing.ownerId)) {
    if (existing.ownerId === member.id) {
      await reply(interaction, 'Você já é o dono desta call privada.');
    } else {
      await reply(interaction, 'Esta call já tem um dono. Use Transferir para mudar a posse.');
    }
    return;
  }
  if (existing) {
    await restoreSnapshot(channel, existing);
    existing = null;
  }

  const snapshot = captureSnapshot(channel);
  const config = await callStore.getConfig(channel.guild.id, member.id);
  const call = {
    guildId: channel.guild.id,
    channelId: channel.id,
    ownerId: member.id,
    snapshot,
    userLimit: config?.userLimit ?? channel.userLimit,
    allowedUserIds: [...(config?.allowedUserIds ?? [])],
    blacklistedUserIds: [...(config?.blacklistedUserIds ?? [])],
  };
  await callStore.setCall(channel.id, call);

  try {
    if (config) {
      await channel.edit({
        userLimit: config.userLimit,
        bitrate: config.bitrate,
        rtcRegion: config.rtcRegion,
        reason: `Applying saved call configuration for ${member.id}`,
      });
    }
    await applyPrivatePermissions(channel, call);
  } catch (error) {
    try {
      await restoreSnapshot(channel, call, `Rolling back failed private call setup for ${member.id}`);
    } catch (restoreError) {
      console.error(`Could not roll back private call setup for ${channel.id}:`, restoreError);
    }
    throw error;
  }

  await reply(interaction, 'Sua call agora é privada. Você é o dono desta call.');
}

async function handleUnprivate(interaction) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction);
  requireOwnerOrAuthorized(member, call);
  await restoreSnapshot(channel, call, `Call made public by ${member.id}`);
  await reply(interaction, 'A call voltou às permissões e configurações originais.');
}

async function handleOwnerView(interaction) {
  const { channel, call } = await getPrivateContext(interaction);
  await reply(
    interaction,
    call ? `Dono da call: <@${call.ownerId}>` : 'Esta call está pública e ainda não tem dono.',
  );
}

async function handleLimitButton(interaction) {
  const { member, channel, call } = await getPrivateContext(interaction);
  requireOwnerOrAuthorized(member, call);

  const input = new TextInputBuilder()
    .setCustomId('limit')
    .setLabel('Limite de pessoas (0 = sem limite)')
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(2)
    .setRequired(true)
    .setValue(String(channel.userLimit));
  const modal = new ModalBuilder()
    .setCustomId(`call_limit_modal:${channel.id}`)
    .setTitle('Definir limite da call')
    .addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleLimitSubmit(interaction, channelId) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction, channelId);
  requireOwnerOrAuthorized(member, call);

  const rawLimit = interaction.fields.getTextInputValue('limit').trim();
  if (!/^\d{1,2}$/.test(rawLimit) || Number(rawLimit) > 99) {
    await reply(interaction, 'Informe um número inteiro entre 0 e 99.');
    return;
  }

  const userLimit = Number(rawLimit);
  const updatedCall = { ...call, userLimit };
  await setCallAndApply(channel, call, updatedCall, async () => {
    await channel.edit({ userLimit, reason: `Call limit changed by ${member.id}` });
  });
  await reply(interaction, `Limite da call definido para ${userLimit === 0 ? 'ilimitado' : userLimit}.`);
}

async function chooseBlacklistAction(interaction, channelId) {
  const addButton = new ButtonBuilder()
    .setCustomId(`call_blacklist_add:${channelId}`)
    .setLabel('Adicionar à blacklist')
    .setStyle(ButtonStyle.Secondary);
  const removeButton = new ButtonBuilder()
    .setCustomId(`call_blacklist_remove:${channelId}`)
    .setLabel('Remover da blacklist')
    .setStyle(ButtonStyle.Secondary);
  const payload = {
    content: 'Escolha o que deseja fazer com a blacklist:',
    components: [new ActionRowBuilder().addComponents(addButton, removeButton)],
    ephemeral: true,
  };
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
}

async function handleBlacklistChoice(interaction, action, channelId) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction, channelId);
  requireOwnerOrAuthorized(member, call);
  const operation = action.endsWith('add') ? 'blacklist_add' : 'blacklist_remove';
  await showUserSelect(
    interaction,
    operation,
    channel.id,
    operation === 'blacklist_add' ? 'Selecione quem bloquear na call.' : 'Selecione quem liberar da blacklist.',
  );
}

async function getSelectedMember(interaction) {
  const memberId = interaction.values[0];
  return interaction.guild.members.cache.get(memberId)
    ?? interaction.guild.members.fetch(memberId);
}

async function handleUserSelect(interaction, action, channelId) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction, channelId);
  requireOwnerOrAuthorized(member, call);
  const target = await getSelectedMember(interaction);
  if (target.id === call.ownerId) {
    await reply(interaction, 'O dono da call não pode ser alvo desta ação.');
    return;
  }
  if (
    (action === 'blacklist_add' || action === 'blacklist_remove')
    && target.id === (interaction.client?.user?.id ?? interaction.guild.members.me?.id)
  ) {
    await reply(interaction, 'O bot não pode ser adicionado à blacklist da call.');
    return;
  }

  if (action === 'add' || action === 'remove') {
    const list = new Set(call.allowedUserIds ?? []);
    if (action === 'add') {
      if ((call.blacklistedUserIds ?? []).includes(target.id)) {
        await reply(interaction, 'Esse membro está na blacklist. Remova-o dela antes de adicionar.');
        return;
      }
      list.add(target.id);
    } else {
      list.delete(target.id);
    }
    const updatedCall = { ...call, allowedUserIds: [...list] };
    await setCallAndApply(channel, call, updatedCall, () => applyPrivatePermissions(channel, updatedCall));
    await reply(
      interaction,
      action === 'add' ? `<@${target.id}> agora pode entrar na call.` : `O acesso de <@${target.id}> foi removido.`,
    );
    return;
  }

  if (action === 'blacklist_add' || action === 'blacklist_remove') {
    const list = new Set(call.blacklistedUserIds ?? []);
    const allowed = new Set(call.allowedUserIds ?? []);
    if (action === 'blacklist_add') {
      list.add(target.id);
      allowed.delete(target.id);
    } else {
      list.delete(target.id);
    }

    const updatedCall = {
      ...call,
      allowedUserIds: [...allowed],
      blacklistedUserIds: [...list],
    };
    const oldConfig = await callStore.getConfig(channel.guild.id, call.ownerId);
    const baseConfig = oldConfig ?? configForCall(channel, call);
    const nextConfig = {
      ...baseConfig,
      allowedUserIds: (baseConfig.allowedUserIds ?? []).filter((id) => !list.has(id)),
      blacklistedUserIds: [...list],
    };
    await callStore.setCallAndConfig(channel.id, updatedCall, channel.guild.id, call.ownerId, nextConfig);
    try {
      await applyPrivatePermissions(channel, updatedCall);
    } catch (error) {
      await callStore.setCallAndConfig(channel.id, call, channel.guild.id, call.ownerId, oldConfig);
      throw error;
    }
    await reply(
      interaction,
      action === 'blacklist_add'
        ? `<@${target.id}> foi adicionado à blacklist persistente.`
        : `<@${target.id}> foi removido da blacklist.`,
    );
    return;
  }

  if (action === 'disconnect') {
    if (target.voice.channelId !== channel.id) {
      await reply(interaction, 'O membro selecionado não está na sua call.');
      return;
    }
    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
    if (!botMember.permissions.has(PermissionFlagsBits.MoveMembers)) {
      await reply(interaction, 'O bot precisa da permissão Mover Membros para desconectar alguém.');
      return;
    }
    await target.voice.disconnect(`Disconnected from private call by ${member.id}`);
    await reply(interaction, `<@${target.id}> foi desconectado da call.`);
    return;
  }

  if (action === 'move') {
    if (!target.voice.channelId) {
      await reply(interaction, 'O membro selecionado não está conectado a um canal de voz.');
      return;
    }
    if (target.voice.channelId === channel.id) {
      await reply(interaction, 'O membro selecionado já está na sua call.');
      return;
    }
    const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
    if (!botMember.permissions.has(PermissionFlagsBits.MoveMembers)) {
      await reply(interaction, 'O bot precisa da permissão Mover Membros para mover alguém.');
      return;
    }
    await target.voice.setChannel(channel, `Moved to private call by ${member.id}`);
    await reply(interaction, `<@${target.id}> foi movido para sua call.`);
    return;
  }

  if (action === 'transfer') {
    if (target.voice.channelId !== channel.id) {
      await reply(interaction, 'A posse só pode ser transferida a alguém que esteja na call.');
      return;
    }
    const updatedCall = { ...call, ownerId: target.id };
    await setCallAndApply(channel, call, updatedCall, () => applyPrivatePermissions(channel, updatedCall));
    await reply(interaction, `A posse da call foi transferida para <@${target.id}>.`);
  }
}

async function saveConfiguration(interaction) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction);
  requireOwnerOrAuthorized(member, call);
  await callStore.setConfig(channel.guild.id, call.ownerId, configForCall(channel, call));
  await reply(interaction, 'As configurações atuais foram salvas para suas próximas calls.');
}

async function useConfiguration(interaction) {
  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction);
  requireOwnerOrAuthorized(member, call);
  const config = await callStore.getConfig(channel.guild.id, call.ownerId);
  if (!config) {
    await reply(interaction, 'Você ainda não salvou uma configuração de call.');
    return;
  }
  await applyConfig(channel, call, config);
  await reply(interaction, 'Sua configuração salva foi aplicada à call.');
}

async function handleButton(client, interaction) {
  const id = interaction.customId;
  if (id.startsWith('call_limit_modal:')) return false;
  if (id.startsWith('call_blacklist_add:') || id.startsWith('call_blacklist_remove:')) {
    const [action, channelId] = id.replace('call_blacklist_', '').split(':');
    await handleBlacklistChoice(interaction, `blacklist_${action}`, channelId);
    return true;
  }

  if (id === 'call_limite') {
    await handleLimitButton(interaction);
    return true;
  }
  if (id === 'call_privar') {
    await handlePrivate(interaction);
    return true;
  }
  if (id === 'call_desprivar') {
    await handleUnprivate(interaction);
    return true;
  }
  if (id === 'call_ver_dono') {
    await defer(interaction);
    await handleOwnerView(interaction);
    return true;
  }
  if (id === 'call_blacklist') {
    await defer(interaction);
    const { member, channel, call } = await getPrivateContext(interaction);
    requireOwnerOrAuthorized(member, call);
    await chooseBlacklistAction(interaction, channel.id);
    return true;
  }
  if (id === 'call_salvar_config') {
    await saveConfiguration(interaction);
    return true;
  }
  if (id === 'call_usar_config') {
    await useConfiguration(interaction);
    return true;
  }

  const actionById = {
    call_adicionar: ['add', 'Selecione o membro que poderá entrar na call.'],
    call_remover: ['remove', 'Selecione o membro cujo acesso será removido.'],
    call_desconectar: ['disconnect', 'Selecione um membro que está na sua call.'],
    call_mover: ['move', 'Selecione o membro que será movido para sua call.'],
    call_transferir: ['transfer', 'Selecione o novo dono que está na sua call.'],
  };
  const action = actionById[id];
  if (!action) return false;

  await defer(interaction);
  const { member, channel, call } = await getPrivateContext(interaction);
  requireOwnerOrAuthorized(member, call);
  await showUserSelect(interaction, action[0], channel.id, action[1]);
  return true;
}

async function handleModal(interaction) {
  const match = interaction.customId.match(/^call_limit_modal:(\d{17,20})$/);
  if (!match) return false;
  await handleLimitSubmit(interaction, match[1]);
  return true;
}

async function handleUserMenu(interaction) {
  const match = interaction.customId.match(/^call_select:([a-z_]+):(\d{17,20})$/);
  if (!match) return false;
  await handleUserSelect(interaction, match[1], match[2]);
  return true;
}

async function callPanelHandler(_client, interaction) {
  if (!interaction.customId?.startsWith('call_')) return false;

  try {
    if (interaction.isButton()) return await handleButton(_client, interaction);
    if (interaction.isModalSubmit()) return await handleModal(interaction);
    if (interaction.isUserSelectMenu()) return await handleUserMenu(interaction);
    return false;
  } catch (error) {
    console.error(`Call panel interaction failed (${interaction.customId}):`, error);
    await reply(interaction, error.message || 'Não foi possível concluir essa ação.');
    return true;
  }
}

callPanelHandler.restoreSnapshot = restoreSnapshot;
module.exports = callPanelHandler;
