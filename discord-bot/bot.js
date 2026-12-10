// Crimson Caravan, the trade bot. Settings come from the environment, never from a file in this repository:
//   CARAVAN_TOKEN    the bot's token, from https://discord.com/developers/applications (a secret)
//   CARAVAN_CHANNEL  the channel where it writes (right click on it, Copy channel ID)
//   CARAVAN_GUILD    optional: your Discord server; its commands then appear at once instead of within an hour
//   CARAVAN_LANG     optional: language of the channel, es (default) or en
//   CARAVAN_URL      optional: the war server's local address (http://127.0.0.1:4040)
//   CARAVAN_DATA     optional: the war server's data folder, where bot.key is and where the bot remembers its messages
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Gateway, Rest } from './src/discord.js';
import { Api, Bot } from './src/app.js';

const env = process.env, here = path.dirname(fileURLToPath(import.meta.url)), data = env.CARAVAN_DATA || path.join(here, '..', 'strategic-server', 'data'), stop = (why) => { console.error(`crimson caravan: ${why}`); process.exit(2); };
const token = (env.CARAVAN_TOKEN ?? '').trim(), channel = (env.CARAVAN_CHANNEL ?? '').trim(), guild = (env.CARAVAN_GUILD ?? '').trim() || null; delete process.env.CARAVAN_TOKEN;
if (!token) stop('CARAVAN_TOKEN is missing'); if (!/^\d{17,20}$/.test(channel)) stop('CARAVAN_CHANNEL must be the number of a channel'); if (guild && !/^\d{17,20}$/.test(guild)) stop('CARAVAN_GUILD must be the number of a server');
const log = (s) => console.log(`${new Date().toISOString()} ${String(s).replaceAll(token, '[token]')}`);
const rest = new Rest({ token, api: env.CARAVAN_DISCORD || undefined }), api = new Api({ url: env.CARAVAN_URL || 'http://127.0.0.1:4040', key: () => { try { return fs.readFileSync(path.join(data, 'bot.key'), 'utf8').trim(); } catch { return ''; } } }); // read each time: the war server may not have made it yet
const bot = new Bot({ rest, api, channel, guild, lang: env.CARAVAN_LANG === 'en' ? 'en' : 'es', stateFile: path.join(data, 'discord-bot.json'), log, every: Number(env.CARAVAN_EVERY) || 20000 });
let url; try { url = (await rest.call('GET', '/gateway/bot')).url; } catch (e) { stop(e.status === 401 ? 'Discord does not accept CARAVAN_TOKEN' : String(e.message).replaceAll(token, '[token]')); }
const gateway = new Gateway({ token, url, log, on: (t, d) => (t === 'READY' ? bot.ready(d) : t === 'INTERACTION_CREATE' ? bot.interaction(d) : t === 'REFUSED' ? process.exit(2) : null) }).start();
setInterval(() => bot.step(), Number(env.CARAVAN_LOOK) || 4000);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { gateway.stop(); setTimeout(() => process.exit(0), 300); });
