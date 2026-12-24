const callStore = require('../utils/callStore');
const callPanelHandler = require('../handlers/callPanelHandler');

module.exports = {
  name: 'voiceStateUpdate',
  async execute(_client, oldState, newState) {
    if (!oldState.channelId || oldState.channelId === newState.channelId) return;

    const call = await callStore.getCall(oldState.channelId);
    if (!call || call.ownerId !== oldState.id) return;

    const channel = oldState.channel
      ?? await oldState.guild.channels.fetch(oldState.channelId);

    await callPanelHandler.restoreSnapshot(
      channel,
      call,
      `Restoring original call settings after owner ${call.ownerId} left`,
    );
    console.log(`Restored voice channel ${channel.id} after its owner left.`);
  },
};
