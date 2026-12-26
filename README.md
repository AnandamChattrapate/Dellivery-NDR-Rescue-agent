# Dellivery NDR Rescue agent

An agent that contacts customers after a failed delivery, fixes the problem in chat, and writes the result to the transport system (TMS).

Status: v1. The chat works on the customer chat page and through the eval endpoints, for all five failure reasons, in English, Hinglish, Hindi and Tamil. After 30 minutes of silence the service saves one reminder, then the case goes to staff. The poller and the staff console do not exist yet. See the [plan](docs/agent-plan.md) and the [decisions](docs/decisions.md).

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

`npm run test:sandbox -- http://localhost:3000` plays 30 customers against a running service with the real AI and the TMS sandbox. It uses AI credit and takes several minutes. Set `EVAL_HOOKS=1` first.

## Deploy

See the [deployment guide](docs/deployment.md).

## Customer chat page

Each chat has its own page: `/chat/{conversation_id}`. It works on a phone, shows the whole chat, and shows new messages, such as the reminder, within 5 seconds.

The random id in the link is the only protection, so anyone with the link can read and answer the chat. Do not share it.

Nothing sends the link to the customer yet. For now, start a chat with the eval endpoint below, then open the page with its `conversation_id`.

| Request | Response |
|---|---|
| `GET /api/chat/{id}/messages` | `{"brand","messages":[{"from","text","at"}]}`, with `from` as `agent` or `customer` |
| `POST /api/chat/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |

## Eval endpoints

They work only when `EVAL_HOOKS=1`. Otherwise they return 404.

| Request | Response |
|---|---|
| `POST /api/eval/conversations` with `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |
