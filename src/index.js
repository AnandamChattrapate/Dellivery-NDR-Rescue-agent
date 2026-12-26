import { createAgent } from './agent.js';
import { createConsole } from './console.js';
import { createLlm } from './llm.js';
import { createPoller } from './poller.js';
import { createServer } from './server.js';
import { loadSettings } from './settings.js';
import { createStore } from './store.js';
import { createTmsClient } from './tms.js';

const { env } = process;
for (const name of ['TMS_BASE_URL', 'LLM_BASE_URL', 'LLM_API_KEY']) {
  if (!env[name]) throw new Error(`${name} is not set`);
}
const port = Number(env.PORT ?? 3000);
const settings = loadSettings();
const store = createStore(env.DB_PATH || 'ndr-rescue.db');
const agent = createAgent({
  store,
  llm: createLlm({ url: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'anthropic/claude-haiku-5-5' }),
  settings,
});
// One client for each key, because the TMS counts requests for each key.
const clients = new Map();
const createTms = (apiKey) => {
  if (!clients.has(apiKey)) clients.set(apiKey, createTmsClient({ baseUrl: env.TMS_BASE_URL, apiKey }));
  return clients.get(apiKey);
};

const server = createServer({
  agent, createTms, tmsApiKey: env.TMS_API_KEY, evalHooks: env.EVAL_HOOKS === '1',
  staffConsole: createConsole({ store, agent, usdToInr: settings.usdToInr }), consolePassword: env.CONSOLE_PASSWORD,
}).listen(port, () => console.log(`Listening on port ${port}`));

// The reminder uses no TMS call and no AI call.
setInterval(() => agent.remind().catch((error) => console.error(`reminder failed: ${error.name}`)), 60_000).unref();

if (env.POLLER === '1') {
  if (!env.TMS_API_KEY) throw new Error('TMS_API_KEY is not set, and the poller needs it');
  const poll = createPoller({ tms: createTms(env.TMS_API_KEY), store, agent });
  const next = async () => {
    await poll().catch((error) => console.error(`poll failed: ${error.name} ${error.code ?? ''}`));
    setTimeout(next, 60_000).unref();
  };
  next();
}

// Finish open requests first, so that a deployment does not cut a TMS write.
process.on('SIGTERM', () => server.close(() => process.exit()));
