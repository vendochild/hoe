const callPanelHandler = require('../handlers/callPanelHandler');

module.exports = {
  name: 'interactionCreate',
  async execute(client, interaction) {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      await command.execute(interaction, [], client);
      return;
    }

    await callPanelHandler(client, interaction);
  },
};
