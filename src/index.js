import { createAgent } from './agent.js';
import { createLlm } from './llm.js';
import { createServer } from './server.js';
import { loadSettings } from './settings.js';
import { createStore } from './store.js';
import { createTmsClient } from './tms.js';

const { env } = process;
const port = Number(env.PORT ?? 3000);
const agent = createAgent({
  store: createStore(env.DB_PATH || 'ndr-rescue.db'),
  llm: createLlm({ url: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'anthropic/claude-haiku-5-5' }),
  settings: loadSettings(),
});
const createTms = (apiKey) => createTmsClient({ baseUrl: env.TMS_BASE_URL, apiKey });

createServer({ agent, createTms, evalHooks: env.EVAL_HOOKS === '1' })
  .listen(port, () => console.log(`Listening on port ${port}`));
