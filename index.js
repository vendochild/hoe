require('dotenv').config();

const { Client, GatewayIntentBits } = require('discord.js');
const loadCommands = require('./handlers/commandHandler');
const loadEvents = require('./handlers/eventHandler');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildBans,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

loadCommands(client);
loadEvents(client);

client.on('error', (error) => {
  console.error('Discord client error:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
  process.exitCode = 1;
});

if (!process.env.DISCORD_TOKEN) {
  throw new Error('DISCORD_TOKEN must be configured in the environment.');
}

client.login(process.env.DISCORD_TOKEN).catch((error) => {
  console.error('Failed to log in to Discord:', error);
  process.exitCode = 1;
});
