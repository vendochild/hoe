require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { REST, Routes } = require('discord.js');

async function deployCommands() {
  const { CLIENT_ID, DISCORD_TOKEN } = process.env;
  if (!CLIENT_ID || !DISCORD_TOKEN) {
    throw new Error('CLIENT_ID and DISCORD_TOKEN must be configured in the environment.');
  }

  const commandsPath = path.join(__dirname, 'commands');
  const commands = fs.readdirSync(commandsPath)
    .filter((file) => file.endsWith('.js'))
    .map((file) => require(path.join(commandsPath, file)))
    .filter((command) => command.data)
    .map((command) => command.data.toJSON());

  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
  const registered = await rest.get(Routes.applicationCommands(CLIENT_ID));

  for (const command of commands) {
    const existing = registered.find((entry) => entry.name === command.name);
    if (existing) {
      await rest.put(Routes.applicationCommand(CLIENT_ID, existing.id), { body: command });
    } else {
      await rest.post(Routes.applicationCommands(CLIENT_ID), { body: command });
    }
    console.log(`Registered /${command.name}`);
  }
}

deployCommands().catch((error) => {
  console.error('Failed to deploy slash commands:', error);
  process.exitCode = 1;
});
