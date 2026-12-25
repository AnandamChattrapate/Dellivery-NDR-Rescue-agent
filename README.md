# Dellivery NDR Rescue agent

An agent that contacts customers after a failed delivery, fixes the problem in chat, and writes the result to the transport system (TMS).

Status: v0. The chat works through the eval endpoints for all five failure reasons, in English, Hinglish, Hindi and Tamil. The poller, the reminder and the staff console do not exist yet. See the [plan](docs/agent-plan.md) and the [decisions](docs/decisions.md).

## Run

Requires Node 22.13 or later. There are no dependencies to install.

```bash
cp .env.example .env
npm start
```

Check the service at `http://localhost:3000/health`.

## Test

```bash
npm test
```

`npm run test:sandbox -- http://localhost:3000` plays 24 customers against a running service with the real AI and the TMS sandbox. It uses AI credit and takes several minutes. Set `EVAL_HOOKS=1` first.

## Deploy

See the [deployment guide](docs/deployment.md).

## Eval endpoints

They work only when `EVAL_HOOKS=1`. Otherwise they return 404.

| Request | Response |
|---|---|
| `POST /api/eval/conversations` with `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |
