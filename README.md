# Dellivery NDR Rescue agent

When a delivery fails, this agent contacts the customer in a chat, fixes the problem, and saves the result in the transport system (TMS). It works in English, Hinglish, Hindi and Tamil. Staff can follow every chat and take over at any time.

NDR means "non-delivery report": one failed delivery.

| Live service | Address |
|---|---|
| Health check | <https://ndr.rigora.in/health> |
| Staff console, open for this demo | <https://ndr.rigora.in/console> |
| Eval endpoints | `https://ndr.rigora.in/api/eval/conversations`, see [API](#api) |

## Test logins

| Page | Sign-in |
|---|---|
| [Staff console](https://ndr.rigora.in/console) | None for this demo. It holds only test data from the TMS sandbox. For real use, it asks for a name and a shared password. |
| Customer chat page | None. Open a case in the console, then select **Customer page**. |
| Eval endpoints | None. Send your own TMS sandbox key in the request. |

## Feature status

| | Feature | Status |
|---|---|---|
| M1 | [Discovery note](docs/discovery.md) | Done |
| M2 | TMS client: retries, request limit, pages, and one save for each change | Done |
| M3 | Chat for each failure reason in four languages, with a confirmation, one reminder, and a polite close | Done |
| M4 | Result saved in the TMS, and a timeline for each parcel | Done |
| M5 | Staff console: live list, filters, chat, takeover and metrics | Done |
| M6 | Hidden personal data, no promises, STOP | Done |
| G1 | Test with the 300 sample chats, and the cost in rupees | Done: 300 of 300 |
| G2 | Settings for each brand | Not built |
| Bonus | Pincode check | Done |
| Bonus | Replies in Tamil and Hindi script | Done, not checked by a native speaker |
| Bonus | Outbound voice call | Not built |
| Extra | Translation of Hindi and Tamil chats for staff | Done |

## What the agent does

| Reason for the failure | What the agent asks | What it can save in the TMS |
|---|---|---|
| Customer not reachable | Which day and time? | A new delivery slot |
| Customer wants a later delivery | Which day and time? | A new delivery slot |
| Wrong address | House, landmark and pincode? Then, which day and time? | A new address, after a pincode check, and a new delivery slot |
| No cash ready | Pay online, or a new day with cash? | Online payment and a new slot, or only a new slot |
| Customer refused | Do you still want the order? | A new slot, or a return to the seller |

The agent always repeats the details and saves them only after the customer says yes. If a message is unclear, it asks again and does not guess.

## How the parts fit together

![The customer, the staff and the test program use one web server. The agent applies the rules, asks the AI only when code cannot read a message, and saves changes to the TMS.](docs/diagrams/system.svg)

- **The AI only reads.** It says what the customer wants. Code decides the next step and picks each reply from fixed texts, so the AI cannot promise a refund or a discount.
- **One service, no dependencies.** It uses Node.js and its built-in SQLite database.

## What happens to one message

![A message goes through a STOP check, then code or the AI reads it. The rules then ask a question, confirm the details, save the change, or give the case to staff.](docs/diagrams/one-message.svg)

Staff get the case when the customer is angry, asks for a person twice, or is still not clear after three questions. At the first request for a person, the agent offers to fix the problem in the chat. They also get it after too many booking changes, after a third failed delivery, or when the TMS does not save a change.

## One chat, step by step

![The service finds a new case, the customer names a day and time, and the agent books the delivery after a yes.](docs/diagrams/one-chat.svg)

The TMS sometimes saves a change but loses the answer. The agent stores a key before each change and sends the same key on every retry, so the TMS saves the change once and never books a delivery twice.

## The status of a chat

![A chat is active, resolved, with staff, or stopped. A silent customer gets one reminder, and then staff get the case.](docs/diagrams/chat-status.svg)

- **Silence:** after 24 hours, the customer gets one reminder. After 24 more hours, staff get the case. A late reply returns it to the agent, unless a person took it over.
- **STOP:** the agent confirms once and is then silent for good. Staff cannot write to this customer either.

The client gave no deadline for a return. We assume 3 days, so staff still have a day to call the customer.

## Privacy and safety

- Messages with an address never go to the AI. In other messages, each word that is not on a list of common words is hidden.
- The agent never returns a parcel because of silence.
- The TMS key, the AI key and the console password are only in `.env`, which is not in this repository.

## Staff console

Open `/console`. With `CONSOLE_OPEN=1`, as in our demo, everyone can use it, and the staff name is "Staff". Otherwise, type your name and the shared password from `CONSOLE_PASSWORD`. Without both settings, the console returns 404.

| Page | What it shows |
|---|---|
| **Needs staff** | Cases that wait for a person, with the longest wait at the top. Each case shows why the agent gave it to staff. |
| **No reply** | Customers who did not answer the reminder |
| **All cases** | Every case, with search, filters and metrics. The list shows 200 cases at most. |

Open a case to see every event of the parcel. **Take over** stops the agent, and you write to the customer. The customer sees your name. Then select **Hand back to agent** or **Mark as done**.

**Show English** adds an English translation below each Hindi or Tamil message. **Translate to Hindi** or **Translate to Tamil** changes your English reply, and shows what the translation says in English before you send it. Chrome translates on your computer, so no message goes to another company. This needs a recent Chrome on a computer, and other browsers hide the buttons. Hinglish is not translated.

The metrics are contacted, replied, resolved, rescued, returned, opted out, median time to resolve, and AI cost for each rescued parcel. "Rescued" means that a new slot, address or online payment is saved in the TMS. It does not mean that the parcel was delivered.

## Setup

You need Node.js 22.13 or later. There is nothing to install.

```bash
cp .env.example .env
```

[`.env.example`](.env.example) lists each setting, without any secret. Add your own `LLM_API_KEY` to `.env`. Then start the service:

```bash
npm start
```

Open `http://localhost:3000/health` to check it.

| Setting | Effect |
|---|---|
| `EVAL_HOOKS=1` | Turns on the eval endpoints |
| `CONSOLE_PASSWORD` | Turns on the staff console, with a sign-in |
| `CONSOLE_OPEN=1` | Opens the staff console to everyone. Use it only for a demo with test data. |
| `LLM_MODEL`, `LLM_FALLBACK_MODEL` | The AI model, and the second model that reads a message when the first one fails twice |
| `POLLER=1` and `TMS_API_KEY` | Finds new cases every minute and starts a chat for each one |
| `REMINDER_MINUTES` | Minutes of silence before the one reminder, 1440 (24 hours) by default |
| `STAFF_AFTER_MINUTES` | Minutes of silence after the reminder until staff get the case, 1440 by default |
| `CITY_CHANGE_TO_STAFF=0` | Lets the agent save an address in another pilot city. By default, staff handle each move. |

On its first start, the poller reads the whole list in about 3 minutes. It does not message cases that failed more than 30 minutes before. To put the service on a server, see the [deployment guide](docs/deployment.md).

## Test it

| Command | What it does | Result |
|---|---|---|
| `npm test` | Unit tests, without the network | 122 of 122 |
| `npm run test:samples -- <pilot pack folder>` | The client's 300 sample chats, with the real AI and a simulated TMS | 300 of 300, first run 244 |
| `npm run test:hard` | 192 hard chats that we wrote: unclear times, corrections, half answers, typing mistakes, anger against STOP, requests for a person | 192 of 192, first run 173 |
| `npm run test:sandbox -- <service address>` | 30 customers at once, with the real AI and the TMS sandbox | 30 of 30 |

These are the results of 27 December 2026, and of 26 December for the sandbox test. We fixed the agent with the sample chats and the hard chats. For new difficult messages, expect a result near the first run of the hard chats, 90%.

The last three commands use AI credit. Run one at a time, because the AI key allows 60 requests a minute. The sandbox test needs `TMS_API_KEY`, and the service needs `EVAL_HOOKS=1`.

The AI cost is about ₹0.02 for each rescued parcel in the sample chats, at ₹90 for a dollar.

## API

| Request | Response |
|---|---|
| `POST /api/eval/conversations` with `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}` |
| `GET /api/chat/{id}/messages` | `{"brand","messages":[{"from","text","at"}]}`. `from` is `agent`, `staff`, `customer` or `notice`. Staff messages also have `by`. |
| `POST /api/chat/{id}/messages` with `{"text"}` | `{"messages":[{"text"}]}` |
| `GET /health` | `{"status":"ok"}` |

A reply comes after the TMS has saved the change. If it takes more than 25 seconds, the response starts with spaces, so that a proxy does not cut it. It is still valid JSON.

The customer page is `/chat/{id}`. The random id is its only protection, so do not share the link.

## AI usage log

**In the product:** Claude Haiku 5.5, through RapidRouter, reads customer messages that code cannot read. It returns an intent, a day, a time and a language. It writes no replies and changes nothing in the TMS. If it fails twice, GPT-6 Luna reads the message. If that fails too, code reads STOP, yes, no, addresses and simple days, and the agent asks again about the rest.

**To build it:** we used Claude Code with Claude Opus 5.6. Each commit that it helped with names it as co-author.

| Date | What the AI did | What a person did |
|---|---|---|
| 25 Dec 2026 | Read the brief, tested the TMS sandbox, and wrote the discovery note, the plan and the TMS client | Chose the AI model and the open rules |
| 26 Dec | Wrote the agent, tests, chat page, poller and console, and put the service on the server | Decided STOP, landmark, privacy, booking and city rules. Entered all keys and passwords. Approved each push and deployment. |
| 26 Dec | Wrote the hard chats and fixed what they found | Asked for harder tests, clearer colors, and the reason for each handover |
| 27 Dec | Wrote the README, the diagrams, the architecture document, the translation, and the offer of help | Asked for the translation, and questioned why staff got a case at the first request for a person |
| 27 Dec | Made the agent ask for the delivery day after a new address or online payment, and changed the waiting times | Read a live chat and saw that the agent did not ask for the day. Decided the reminder after 24 hours, and staff after 24 more. |

What the AI got wrong at first, and how we found it:

- 56 of the 300 sample chats and 18 of the first 160 hard chats failed on the first run.
- The agent did not read "do not contact me" in Hindi and Tamil as STOP. A hard chat found it.
- The privacy filter hid the Tamil word for "manager", so a customer could not reach a person. A hard chat found it.
- After it saved an address or a switch to online payment, the agent did not ask for the delivery day. A person found it.
- Staff got silent customers after 30 minutes, which was too early. A person found it.

## Known limits

- Both AI models use one gateway, RapidRouter. If it is down, only simple messages work, and staff get the rest.
- We checked the second AI model with 13 messages, not with all sample chats.
- Nothing sends the chat link to the customer yet. Staff open it from the console.
- No native speaker has checked the Hinglish, Hindi and Tamil texts.
- Staff get no alert when a customer replies after a takeover.
- The TMS does not show if a parcel was delivered later.
- After a restart, an open eval chat cannot save to the TMS, because the test key is only in memory.

## More documents

- [Architecture](ARCHITECTURE.md): the diagram, the data model, the trade-offs, and the code
- [Discovery note](docs/discovery.md): users, process, metrics, scope and risks
- [Decisions](docs/decisions.md): each decision, and each assumption
- [Plan](docs/agent-plan.md): what we built, in which order
- [TMS tests](docs/tms-test-plan.md): how the sandbox behaves
- [Deployment guide](docs/deployment.md)
