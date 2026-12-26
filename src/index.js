import { createAgent } from './agent.js';
import { createLlm } from './llm.js';
import { createServer } from './server.js';
import { loadSettings } from './settings.js';
import { createStore } from './store.js';
import { createTmsClient } from './tms.js';

const { env } = process;
for (const name of ['TMS_BASE_URL', 'LLM_BASE_URL', 'LLM_API_KEY']) {
  if (!env[name]) throw new Error(`${name} is not set`);
}
const port = Number(env.PORT ?? 3000);
const agent = createAgent({
  store: createStore(env.DB_PATH || 'ndr-rescue.db'),
  llm: createLlm({ url: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'anthropic/claude-haiku-5-5' }),
  settings: loadSettings(),
});
const createTms = (apiKey) => createTmsClient({ baseUrl: env.TMS_BASE_URL, apiKey });

const server = createServer({ agent, createTms, tmsApiKey: env.TMS_API_KEY, evalHooks: env.EVAL_HOOKS === '1' })
  .listen(port, () => console.log(`Listening on port ${port}`));

// The reminder uses no TMS call and no AI call.
setInterval(() => agent.remind().catch((error) => console.error(`reminder failed: ${error.name}`)), 60_000).unref();

// Finish open requests first, so that a deployment does not cut a TMS write.
process.on('SIGTERM', () => server.close(() => process.exit()));
