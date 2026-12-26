# Dellivery NDR Rescue agent

An agent that contacts customers after a failed delivery, fixes the problem in chat, and writes the result to the transport system (TMS).

Status: v1. The chat works on the customer chat page and through the eval endpoints, for all five failure reasons, in English, Hinglish, Hindi and Tamil. A silent customer gets one reminder, a day before the parcel can go back. Then the case goes to staff. The service finds new cases in the TMS by itself, and staff follow and take over chats in a console. See the [plan](docs/agent-plan.md) and the [decisions](docs/decisions.md).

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

`npm run test:samples -- <pilot pack folder>` plays the client's 300 sample chats with the real AI and a fake TMS. `npm run test:hard` plays 160 hard chats that we wrote: unclear times, corrections, half answers, typing mistakes, and anger against STOP. If a message is unclear, the agent must ask and never guess. Run one AI test at a time, because the AI key allows 60 requests a minute.

| Test, 26 Dec 2026 | First run | After fixes |
|---|---|---|
| 300 sample chats | 244 (81%) | 300 |
| 160 hard chats | 142 (89%) | 160 |

We fixed the agent with these chats, so expect a result near the first run of the hard chats for new messages.

## Deploy

See the [deployment guide](docs/deployment.md).

## Customer chat page

Each chat has its own page: `/chat/{conversation_id}`. It works on a phone, shows the whole chat, and shows new messages, such as the reminder, within 5 seconds.

The random id in the link is the only protection, so anyone with the link can read and answer the chat. Do not share it.

Nothing sends the link to the customer yet. Staff can open it from the console.

| Request | Response |
|---|---|
| `GET /api/chat/{id}/messages` | `{"brand","messages":[{"from","text","at"}]}`, with `from` as `agent`, `staff`, `customer` or `notice`. Staff messages also have `by`, the name that the staff member typed at sign-in. |
| `POST /api/chat/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |

## Staff console

Open `/console` and sign in with your name and the shared password from `CONSOLE_PASSWORD`. Without that variable, the console returns 404.

- **Needs staff:** the first page. It shows only the cases that wait for a person, with the longest wait at the top. Each case shows why the agent gave it to staff, and the last customer message before that.
- **No reply:** customers who did not answer the one reminder. If one replies, the agent takes the case back, unless a person took it over.
- **All cases:** every case, the metrics, and the filters. The metrics are contacted, replied, resolved, rescued, returned, opted out, median time to resolve, and AI cost per rescue in rupees (`USD_TO_INR`, 90 by default).
  Filter by status, reason or language, or search by AWB or brand. Each list shows 200 cases at most.
- **Chat:** every event of the parcel, also from its other chats.
- **Take over:** the agent goes silent, and staff write to the customer. Then hand back to the agent, or mark the case as done. After STOP, nobody can write.

"Rescued" means that a new slot, address or online payment is saved in the TMS. It does not mean that the parcel was delivered.

## Automatic start of chats

Set `POLLER=1` and `TMS_API_KEY`. Every minute the service reads the end of the TMS case list and starts one chat for each new case. Once an hour it reads the whole list. The first read takes about 3 minutes and does not message cases that failed more than 30 minutes ago.

## Eval endpoints

They work only when `EVAL_HOOKS=1`. Otherwise they return 404. If an answer takes more than 25 seconds, the response starts with spaces, so that a proxy does not cut it. It is still valid JSON.

| Request | Response |
|---|---|
| `POST /api/eval/conversations` with `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |
