module.exports = {
  name: 'messageCreate',
  async execute(client, message) {
    if (message.author.bot) return;

    const match = message.content.match(/^h!(\S+)(?:\s+([\s\S]*))?$/i);
    if (!match) return;

    const commandName = match[1].toLowerCase();
    const command = client.commands.get(commandName);
    if (!command) return;

    if (!command.deletesInvocationMessage) {
      try {
        await message.delete();
      } catch (error) {
        console.error(`Could not delete prefix command message ${message.id}:`, error);
      }
    }

    await command.execute(message, match[2] ? [match[2]] : [], client);
  },
};
