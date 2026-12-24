const fs = require('node:fs');
const path = require('node:path');

module.exports = function loadEvents(client) {
  const eventsPath = path.join(__dirname, '..', 'events');

  for (const file of fs.readdirSync(eventsPath).filter((entry) => entry.endsWith('.js'))) {
    const event = require(path.join(eventsPath, file));

    if (!event.name || typeof event.execute !== 'function') {
      throw new TypeError(`Event ${file} must export a name and execute function.`);
    }

    const listener = (...args) => {
      Promise.resolve(event.execute(client, ...args)).catch((error) => {
        console.error(`Error in ${event.name} event:`, error);
      });
    };

    if (event.once) {
      client.once(event.name, listener);
    } else {
      client.on(event.name, listener);
    }
  }
};
