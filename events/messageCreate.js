module.exports = {
  name: 'messageCreate',
  async execute(client, message) {
    if (message.author.bot) return;

    const prefix = process.env.PREFIX || '!';
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/\s+/);
    const commandName = args.shift()?.toLowerCase();
    if (!commandName) return;

    const command = client.commands.get(commandName);
    if (!command) return;

    await command.execute(message, args, client);
  },
};
