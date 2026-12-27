# Architecture

One Node.js service finds failed deliveries, talks to customers, and saves the result in the TMS. It has no dependencies, and it keeps its data in one SQLite file.

- [Diagram](#diagram)
- [How a case moves through the system](#how-a-case-moves-through-the-system)
- [Data model](#data-model)
- [How a TMS change is saved once](#how-a-tms-change-is-saved-once)
- [Privacy and safety](#privacy-and-safety)
- [Trade-offs](#trade-offs)
- [What changes for a real rollout](#what-changes-for-a-real-rollout)
- [The code](#the-code)

## Diagram

![The customer, the staff and the test program use one web server. The agent applies the rules, asks the AI only when code cannot read a message, and saves changes to the TMS.](docs/diagrams/system.svg)

The brief expects this flow: TMS events, agent, customer channel, TMS write-back, ops console. Each part is in this diagram:

| Part in the brief | Our part |
|---|---|
| NDR events, webhook or polling | A poller reads the TMS case list every minute. The TMS webhook drops events, so we do not use it. |
| Agent orchestrator | The agent. Its rules are code. |
| Customer channel | A web chat page for a phone |
| TMS write-back | Safe save and the TMS client |
| Ops console | A web page for staff |

## How a case moves through the system

1. The poller finds a new failed delivery and starts a chat. The first message depends on the failure reason.
2. The customer answers. Code reads simple answers, such as "yes", an address, or a day. For other messages, the AI returns one intent from a fixed list, a day and a time. If the first AI model fails twice, a second model reads the message.
3. The rules check the details: the date window, no Sunday, the pincode, and the number of changes.
4. The agent repeats the details. After a yes, it saves the change in the TMS and tells the customer.
5. If a person must act, the case waits in the console and the agent is silent.

The README shows [one message](README.md#what-happens-to-one-message), [one chat](README.md#one-chat-step-by-step) and [the chat statuses](README.md#the-status-of-a-chat) as diagrams.

Messages about the same failed delivery run one after the other, so two quick messages cannot book two slots.

## Data model

![Five tables: conversations, events, writes, seen_cases and poller.](docs/diagrams/database.svg)

| Table | What it holds | Why it exists |
|---|---|---|
| `conversations` | One row for each chat: status, language, the open question, and the case from the TMS | The chat continues after a restart |
| `events` | Every message, AI answer, TMS change, handover and error, with its time | The timeline of a parcel, and the metrics |
| `writes` | One row for each TMS change: its key, details and status | A retry sends the same key |
| `seen_cases` | The cases that the poller has read | One chat for each case |
| `poller` | The last page of the TMS list | A quick read each minute |

- `conversations.status` is `active`, `resolved`, `staff` or `stopped`.
- `writes.status` is `pending`, `done`, `rejected` or `unknown`. "Unknown" means that the TMS may have saved the change.
- `events` link to a chat by `conversation_id`. `writes` link to a case by `ndr_id`. The tables have no foreign keys.

## How a TMS change is saved once

The TMS allows 30 requests a minute, sometimes returns an error, and sometimes saves a change but loses the answer. A second booking costs the courier a penalty.

1. The agent stores a key in `writes` before it calls the TMS.
2. It sends this key as the `Idempotency-Key` header. If the call fails, it tries again with the same key, up to 6 times, with a longer wait each time.
3. The TMS ignores a key that it knows, so it saves the change once.
4. If all tries fail, the row becomes `unknown`, and staff check the case.

The TMS ignores new details that come with a used key. For this reason, the key contains a hash of the details and the number of earlier changes.

All calls with one TMS key share one queue, which holds the limit of 30 requests a minute.

## Privacy and safety

| Rule | How the code keeps it |
|---|---|
| No phone number or address goes to the AI | A message that looks like an address stays in our service. In other messages, code hides each word that is not on a list of common words. |
| No promise of a refund or a discount | The AI cannot write to the customer. All replies are fixed texts in `src/replies.js`. |
| STOP is final | Code finds STOP before the AI runs, so it also works when the AI is down. Then nobody can write to this customer, not even staff. |
| Errors in the logs contain no personal data | The logs hold only error names and codes |
| Only staff can open the console | One shared password. Our demo turns this off with `CONSOLE_OPEN=1`, because it holds only test data. |
| Only the customer has the chat link | The link contains a random id. There is no other sign-in. |

One gap remains: an address with only common words, and no pincode, can reach the AI.

## Trade-offs

| We chose | Instead of | What we gain | What it costs |
|---|---|---|---|
| The AI only reads, and code decides | An AI agent that writes replies and calls tools | No false promises, the same result each time, about ₹0.02 for each rescue | Fixed replies sound less natural. A new situation needs new code. |
| Polling every minute | The TMS webhook | No missed cases | Up to a minute of delay, and part of the request limit |
| SQLite in one service | A database server and a queue | Simple to run, and one file to back up | Only one copy of the service can run |
| A confirmation before each change | Saving at once | A wrong reading does not become a wrong booking | One more message for the customer |
| Hiding all uncommon words | Hiding only phone numbers and names | Unknown personal data stays hidden | The AI sometimes misses a word that it needs, and the agent asks again |
| One offer of help before a person | Staff at the first request | Staff get fewer simple cases | The customer must ask twice |
| Our own web chat | WhatsApp | It works now, without an approval from Meta | Nothing sends the link to the customer yet |
| One shared console password | An account for each person | It was fast to build | The typed name is not proof of who acted |
| Chrome translates chats for staff | An AI translation service | Addresses stay on the staff computer | It needs Chrome, and it does not translate Hinglish |

Each decision and assumption is in the [decisions document](docs/decisions.md).

## What changes for a real rollout

- Send the first message through WhatsApp, with the client's approved templates.
- Use the client's own sign-in for staff.
- Move to a database server when one copy of the service is not enough. The limit of 30 requests a minute comes first.
- Agree on the return deadline with the client. We assume 3 days.
- Ask native speakers to check the Hinglish, Hindi and Tamil replies.
- Delete old chats on a schedule, because the database holds addresses.

## The code

| File | Job |
|---|---|
| `src/index.js` | Starts and connects all parts |
| `src/server.js` | Web pages and API |
| `src/agent.js` | The rules of the chat |
| `src/text.js` | Reads simple messages and addresses, finds STOP, and hides words from the AI |
| `src/llm.js` | Asks the AI what the customer wants |
| `src/replies.js` | All replies, in four languages |
| `src/dates.js` | Delivery days and slots |
| `src/tms.js`, `src/writes.js` | TMS calls with retries, the request limit, and one key for each change |
| `src/poller.js` | Finds new failed deliveries |
| `src/console.js`, `src/console.html` | Staff console |
| `src/chat.html` | Customer page |
| `src/store.js` | SQLite database |
| `src/settings.js` | Limits and times |
