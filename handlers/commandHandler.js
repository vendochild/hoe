const fs = require('node:fs');
const path = require('node:path');
const { Collection } = require('discord.js');

module.exports = function loadCommands(client) {
  const commandsPath = path.join(__dirname, '..', 'commands');
  client.commands = new Collection();

  for (const file of fs.readdirSync(commandsPath).filter((entry) => entry.endsWith('.js'))) {
    const command = require(path.join(commandsPath, file));

    if (!command.name || typeof command.execute !== 'function' || !command.data?.toJSON) {
      throw new TypeError(`Command ${file} must export a name, slash data, and execute function.`);
    }

    client.commands.set(command.name.toLowerCase(), command);
  }

  return client.commands;
};
