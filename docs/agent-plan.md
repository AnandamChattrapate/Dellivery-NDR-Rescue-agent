# Plan: chat agent and eval endpoints (Phase 2)

Status: **all four parts are built and live, 27 Dec 2026.** The [decisions document](decisions.md) has the current rules. Where this plan differs, the decisions document is correct.
Updated 25 Dec 2026: section 13 lists the 12 issues we found and the fix for each one. Section 14 plans the parts that were missing.

## Summary (read this first)

**What we build:** a chat agent that talks to a customer after a failed delivery, fixes the problem, and saves the result in Dellivery's system (the TMS).

> **Agent:** We could not deliver your order. Which day and time suit you?
> **Customer:** Tomorrow evening
> **Agent:** Saturday, 26 December, evening. Is this correct?
> **Customer:** Yes
> **Agent:** Done. Your parcel will come on Saturday evening.

**How it works, in five steps:**

1. The customer sends a message.
2. We hide private data, such as names and phone numbers. If the message looks like an address, our code reads it and the AI does not get it.
3. For other messages, the AI tells us what the customer wants. It does nothing else.
4. Our code checks the details and asks the customer to confirm.
5. The customer says yes. Only then do we save to the TMS.

**We build it in four parts:**

| Part | What you get |
|---|---|
| **v0, first** | The basic chat works from start to end for all five failure reasons, in four languages. It includes STOP, hidden private data, and safe saving (no double booking). |
| **v1, after v0 works** | The difficult cases: angry customers, discount requests, off-topic questions, changes of mind, and failures of the AI or the TMS. |
| **v2, automatic start** | The poller finds new failed deliveries and starts each chat. It also sends the one reminder. |
| **v3, staff console** | Staff see every chat, take over, and see the metrics. |

We deploy as soon as v0 works, not at the end.

**Decisions:** section 12 lists them. Every push and deployment still needs a yes.

The sections below give the details. You can skip them.

---

## 1. The main rule

The agent writes to the TMS only after the customer says yes to the exact details.

## 2. Steps for each failure reason

Every flow has the same shape: **ask → check → repeat the details → customer says yes → write → tell the customer.**

| Reason | What the agent does | Example | TMS write |
|---|---|---|---|
| Not reachable | Asks for a day and a time | "Tomorrow evening" → "Saturday, 26 December, evening. Correct?" → "Yes" | `reattempt` |
| Future delivery | Same as above | "कल शाम" → repeats the date in Hindi → "हाँ" | `reattempt` |
| Address issue | Asks for the house line, landmark and pincode. Checks the pincode. | "Flat 7, Example Heights, near Blue Clock Tower, 40001" → "This pincode is not correct" → "400001" → repeats the address → "Yes" | `address`. Then it asks for a date, and saves `reattempt`. |
| COD not ready | Offers online payment or a later slot | "Online payment karna hai" → "Switch to online payment?" → "Haan" | `payment-mode`, then `reattempt`. Or only `reattempt`. |
| Refused or not ordered | Confirms once and does not argue | "I never ordered this" → "Return the parcel?" → "Yes" | `rto` |
| Unknown reason | Uses the not reachable flow | | `reattempt` |

**Attempt number.** The TMS record says which attempt failed (`attempt_no`).

| `attempt_no` | Who handles it |
|---|---|
| 1 or 2 | The agent, with the flows above |
| 3 or more | Staff. The agent sends one message: "Our team will contact you about this delivery." It asks nothing and writes nothing to the TMS. The case goes to the staff list. STOP still works. |

**Move to another city.** Code compares the first three digits of the old and new pincodes. If they differ, as in Mumbai to Delhi, the agent writes nothing, promises no date, and sends the case to staff.

**No landmark.** The agent asks once: "Could you please share a landmark near your house?" Then it saves the address without one.

The customer can change the flow. Example: "Wait, my brother ordered it" stops the return, and the agent asks for a slot.

### Special messages

| Message | What the agent does |
|---|---|
| STOP, in any language | Calls opt-out at once and confirms once: "We will not message you again. This does not cancel your order." Then it sends nothing more. |
| Any message after STOP | Stays silent. Staff see the message and the earlier chat. |
| "Is my data safe?" | "We use your details only for this delivery. Our team and the courier can see them." Never says that data is not stored or not shared. |
| "Stop fooling me, you liars" | This is anger, not an opt-out. Closes politely and offers the operations team. No write. |
| "Who won the match?" | Goes back to the delivery question |
| "Give me 20% off" | Says that it cannot promise this. Offers a new delivery or a return. |
| "I want to talk to a person" | Offers help once and asks the open question again. A second request, or a request with no open question, goes to staff. |

### After STOP

- The agent sends nothing more, even if the customer writes again. This follows the client brief: these customers "must not be messaged again".
- STOP does not cancel the order. A booked slot stays booked.
- A new message from the customer goes to the staff list, with the earlier chat.

## 3. Who decides what

| Code decides | The AI model (Haiku 5.5) does |
|---|---|
| The next step and every reply, from fixed texts in four languages | Finds the intent, for example `reschedule` or `refuse` |
| The real date, slot and pincode checks | Finds the day word and the slot, for example `day_after_tomorrow`, `morning` |
| When to write to the TMS | Finds a request for a refund or discount |
| STOP and plain "yes" or "no", so they also work when the AI is down | Finds less common ways to say STOP |
| The language, from the script and common words | Helps with the language when code is not sure |

The AI never writes a reply. So it cannot promise a refund, and a trick message cannot make it say something wrong. Code rejects any AI answer that is not on the allowed list.

## 4. Personal data

**The rule:** if a message looks like an address, or the agent has just asked for an address, our code reads it. The AI does not get the text.

> **Agent:** Please send your house number, landmark and pincode.
> **Customer:** Flat 7, Example Heights, near Blue Clock Tower, 400001
> **Sent to the AI:** nothing. Our code finds the house line, the landmark and the pincode.

- A message looks like an address if it has a pincode, or a word such as "flat", "road", "near", "गली" or "தெரு".
- If our code cannot read the address, the agent asks again and shows an example. After the second failure, staff take over.
- STOP, "yes" and "no" still work here, because code reads those too.
- For all other messages, code first replaces phone numbers, long numbers, emails, and the name and address from the TMS record. Then it hides every word that is not on our common-word list. Then the AI gets the text.
- Logs hold only IDs and error codes. The database holds the full chat, because staff need to read it.

**The gap that remains:** a customer can type an address when the agent did not ask for one, and use no pincode and no address word. Example: "I am at Example Heights now, come tomorrow". Code does not recognise this as an address, but it hides the words that are not common: "I am at [X] now, come tomorrow". A place or a person whose name is made only of common words can still pass. This is rare, but not impossible.

**After an address request:** the AI gets the reply only if every word is on the common-word list. So "can I pay online?" works, and an address stays on our server.

**The cost of these rules:** the AI can misunderstand a message with hidden words. Then the agent asks again.

## 5. Date and slot checks

- Allowed: today to today + 3 calendar days in India time. No Sunday. No slot that has ended (12 pm, 4 pm, 8 pm).
- If the day is not allowed, the agent says why and offers the nearest day that is allowed.
- Code checks again just before the write. Example: the customer picks "today, morning" at 11:50 and says yes at 12:05. The agent offers a new slot.
- The customer books once and can change the booking three times. The fourth change goes to staff. The TMS has no limit of its own. This is separate from the attempt number in section 2: it counts how often the customer changes the slot, not how often a delivery fails. 
  Example: Amit books a slot and changes it three times. He asks for one more change. The agent writes nothing, says that the team will help, and hands over.

## 6. The A to B to A fix

Problem: the customer picks morning, changes to evening, then changes back to morning. The third request has the same key as the first one, so the TMS ignores it and evening stays.

Fix: we count the finished writes for each parcel and action, and add the count to the key.

- A lost response does not change the count, so the retry uses the same key. No double booking.
- A real change does change the count, so the TMS accepts it.
- If the customer asks for the slot that is already booked, we do not write again.
- We save the key before we send the write. If our server restarts in the middle, it sends the same key again.

**After a return:** our code blocks every later booking, address change, and payment change for that parcel, because the TMS accepts them. Example: Sneha confirms a return, then writes "deliver it tomorrow". The agent writes nothing, says that the team will check, and hands over. STOP still works.

A second switch to online payment is blocked, because it sends a second payment link.

## 7. When something fails

| Failure | What happens |
|---|---|
| The TMS is slow or returns errors | The TMS client already tries up to 6 times with the same key |
| The TMS still fails | The agent tells the customer that the team will complete it. Staff get the case, with a note that the write may have happened. |
| Opt-out fails in the TMS | We still stop all messages. Staff get the case. |
| The AI fails or gives an empty answer | Two tries with Claude Haiku 5.5 and one with GPT-6 Luna. Then code reads a simple day and time, or the agent asks again. After the third failure in a row, staff take over. STOP, yes and no still work. |
| The AI request limit (60 a minute) | The agent waits for the time that the AI service gives, up to 20 seconds. A message with only a day and a time does not use the AI. |
| Code cannot read an address | The agent asks again. After the second failure, staff take over. The AI does not get the text. |
| The reply is not clear | The agent asks again. After the third unclear reply in a row, staff take over. |
| Two messages arrive together | The agent handles them one at a time |

After a handover the agent stays silent, except for STOP.

## 8. Eval endpoints

Both work only when `EVAL_HOOKS=1`. Otherwise they return 404.

| Endpoint | Request | Response |
|---|---|---|
| `POST /api/eval/conversations` | `{"awb","tms_api_key"}` | `{"conversation_id","messages":[{"text"}]}` |
| `POST /api/eval/conversations/{id}/messages` | `{"text"}` | `{"messages":[{"text"}]}`, after the TMS write has finished |

- Each API key gets one TMS client, because the limit of 30 requests a minute is per key.
- The key stays in memory only. After a restart, an open eval chat cannot continue.

## 9. What is stored (SQLite, built into Node)

| Table | Content |
|---|---|
| `conversations` | Parcel, language, current step, status |
| `events` | Every message, AI call with its cost, TMS write and handover. Rows can be added, never changed. |
| `writes` | Each TMS write with its key, saved before we send it and marked when it finishes. Used for the key count, the booking limit, and the block after a return. |

## 10. Files

| File | Job |
|---|---|
| `src/settings.js` | Slot end times, attempt limit, booking limit, reminder time, city-change rule |
| `src/dates.js` | Date and slot checks |
| `src/text.js` | Masking, address reading, STOP, yes and no, language |
| `src/llm.js` | AI call and answer check |
| `src/replies.js` | Fixed replies in four languages |
| `src/store.js` | SQLite |
| `src/writes.js` | Saves each TMS write exactly once |
| `src/agent.js` | Conversation steps |
| `src/tms.js` | TMS client |
| `src/server.js`, `src/index.js` | Eval endpoints, start-up |
| `test/sandbox.js` | Real test of step 5 and step 10 |

We checked `text.js` against the 300 sample conversations: it read all 55 addresses correctly, and found the right language and every STOP. The samples repeat a small set of sentences, so this does not prove that it handles new wording.

## 11. Build order and proof

### v0: the basic flow

| Step | Build | Proof |
|---|---|---|
| 1 | Date checks, address reading, hidden private data, STOP. Write the missing unit tests for the drafts first. Change the masking in `text.js` to the rules in section 4. | Unit tests: Sunday, past slot ("today, morning" at 4 pm), too far ahead, addresses in four languages, no AI call for a message that looks like an address, and hidden uncommon words in every other message |
| 2 | Safe saving: the same key on a retry, and the A to B to A fix | Unit tests: a lost response books once, a restart in the middle of a write books once, and A to B to A reaches the TMS three times |
| 3 | AI client, storage, replies, and the basic flow for all five reasons | Unit tests with a fake AI and a fake TMS. No write happens before "yes". `attempt_no` 3 and a move to another city go to staff with no write. After STOP, the agent sends nothing, even when the customer writes again. |
| 4 | The two eval endpoints | Unit tests: exact response shapes, 404 when off, reply only after the write |
| 5 | **Real test of v0** | All five reasons and STOP through the endpoints, with the real AI and the TMS sandbox. All four languages are used. Read each parcel again from the TMS. |

In v0, before v1 changed it, if the AI or the TMS fails, or a message is not clear, the agent hands over to staff. It never guesses.

The booking limit, the block after a return, and the second slot check moved from step 7 to v0, because the agent needs a rule for a message that comes after a booking. Three AI tries moved from step 8.

**v0 is done when step 5 passes. I show you the result before v1.**

### v1: the difficult cases

| Step | Build | Proof |
|---|---|---|
| 6 | Abuse, discount or refund requests, off-topic questions | Unit tests: polite reply, no promise, no write |
| 7 | Change of mind, blocks after a return, booking limit, second check just before the write | Unit tests for each one. A fourth change to a booking, and any change after a return, send nothing to the TMS. |
| 8 | Better failure handling: ask again when a reply is not clear, AI retries, notes for staff, two messages at once | Unit tests with a broken AI and a broken TMS |
| 9 | Sample test | All 300 conversations with the real AI and a fake TMS (`npm run test:samples`). Report every failure. |

Small local commits after each step. No push and no deployment without your yes.

Not in this phase: the staff console, the poller, and deployment. Section 14 plans them.

## 12. Decisions made

All questions were answered on 26 Dec 2026. The full list is in `decisions.md`.

| # | Question | Decision |
|---|---|---|
| 1 | The customer asks for a day that is not allowed | Offer the nearest allowed day |
| 2 | The language is not known | Start in English, then use the customer's language |
| 3 | What STOP blocks, and what happens after it | The agent confirms once, then stays silent. The order is not cancelled. Later messages go to staff. In the sandbox STOP covers one parcel. For real customers it covers the phone number. |
| 4 | No landmark | Ask once with "Could you please share a landmark near your house?", then save without it |
| 5 | Booking limit | One booking and three changes. The fourth change goes to staff. |
| 6 | An unrelated reply after an address request | The AI gets it only if every word is on the common-word list |
| 7 | An address that code does not recognise | In every message, hide each word that is not on the common-word list |
| 8 | A new address and a new date in one chat | Handle both. After an address is saved without a date, the agent asks for one. |
| 9 | A move to another city | Save nothing and send the case to staff |

## 13. Issues found, and the fix for each one

"Planned" means that no finished code exists yet.

| # | Issue | Fix | Where | State |
|---|---|---|---|---|
| 1 | Slot A → B → A: the TMS ignores the last change | Add the count of finished writes to the key | Section 6, step 2 | Done |
| 2 | The TMS accepts a slot that has passed | Our code checks the slot when the customer picks it, and again just before the write | Section 5, steps 1 and 7 | Done |
| 3 | The TMS has no booking limit | Staff take over at the fourth change to a booking | Section 5, step 7 | Done |
| 4 | The TMS accepts changes after a return | Our code blocks them and hands over | Section 6, step 7 | Done |
| 5 | New cases are on the last page of the list | The poller reads the end of the list | Section 14, step 11 | Done |
| 6 | Nothing starts a chat automatically | Build the poller | Section 14, step 11 | Done |
| 7 | Part of an address can reach the AI | Do not send address messages to the AI, and hide uncommon words in all others | Section 4, step 1 | Done. One gap remains, see section 4. |
| 8 | No agent, console, or deployment | Build v0, deploy it early, then build the console | Steps 1 to 5, 10, and 13 | Done |
| 9 | The drafts have no unit tests | Write the tests before any new code | Step 1 | Done |
| 10 | We do not know what the 31% return rate measures | Ask Ritu | Below | **Waiting for the client** |
| 11 | We do not know when to return a parcel after silence | Ask Ritu | Below | **Waiting for the client** |
| 12 | We do not know if an address fix starts a new delivery | Ask Karan | Below | **Waiting for the client** |

### Questions for the client, and what we do until they answer

We cannot fix issues 10 to 12 alone. None of them stops v0.

| # | Ask | Until they answer |
|---|---|---|
| 10 | **Ritu:** Is 31% a share of all cash orders, or of failed deliveries? | Show the count of returns and the count of failed deliveries. Do not claim progress against 31%. |
| 11 | **Ritu:** When should the desk return a parcel if the customer never replies? Is a reminder after 24 hours of silence right? | The agent never returns a parcel because of silence. The desk gets the case after one reminder. The reminder time is a setting. |
| 12 | **Karan:** After an address update with no slot, does the courier try again? | Save the address and promise no date. Put the case on a staff list named "Address fixed, no slot". |

## 14. After the agent: deployment, poller, and console

| Step | Build | Proof |
|---|---|---|
| 10 | **Deployment, right after v0.** A host that keeps the SQLite file after a restart. Secrets stay out of the repository. | The public address passes the same checks as step 5. A chat is still in the database after a restart. |
| 11 | **Poller and first message (v2)** | Unit tests with a fake TMS: a new case on the last page gets one message, a second read sends nothing, and a case with an opt-out gets nothing. On the sandbox: create a parcel and measure the time to its first message. **Done.** |
| 12 | **Reminder (v2)** | Unit tests with a fake clock: one reminder, then the desk. No reminder after a booking, STOP, or a staff takeover. **Done.** The service saves the reminder in the chat. The customer sees it on the chat page. |
| 12a | **Customer chat page.** A page for each chat, opened with a random link. | Unit tests: the page shows no internal data, unknown links get 404, and STOP works after a restart. A booking and a reminder on the page in a real browser. **Done.** Nothing sends the link yet. |
| 13 | **Staff console (v3).** Staff sign-in, live list with filters, chat view, timeline, takeover, and metrics. | After a takeover the agent sends nothing, except for STOP. Without a sign-in, no customer data is shown. **Done.** |
| 14 | **Full test** | All 300 sample conversations. Report accuracy by language and outcome, every failure, and the AI cost per case. |

Deployment and every push need your yes first.

### How the poller works

1. On the first start, it reads the whole list once and remembers the cases and the last page. It messages only the cases that failed in the last 30 minutes.
2. Every minute, it reads from the remembered last page to the end.
3. If a page has only new cases, or is empty, it also reads the page before it. Cases leave the list, so a new case can move to an earlier page.
4. Before it starts a chat, it checks that the parcel has none. So a restart does not send the message twice.
5. Once an hour, it reads the whole list again, to find any case that it missed.

Example: a delivery fails at 2:00 pm. The poller finds it at about 2:01 pm and starts the chat. The client's limit is 2:30 pm.

A full read waits 4 seconds between pages, so half of the limit of 30 requests a minute stays free for chats.

### Metrics on the console

- Contacted, replied, resolved, and time to resolve
- **Resolved is not rescued.** A booked slot counts as resolved. A parcel counts as rescued only after it is delivered. The sandbox may not show deliveries, so the console must say so if that number is missing.
