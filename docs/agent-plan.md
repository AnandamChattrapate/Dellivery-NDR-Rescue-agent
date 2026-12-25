# Plan: chat agent and eval endpoints (Phase 2)

Status: **waiting for review.** Building stopped on 25 Dec 2026. Nothing from this phase is committed.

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

**We build it in two parts:**

| Part | What you get |
|---|---|
| **v0, first** | The basic chat works from start to end for all five failure reasons, in four languages. It includes STOP, hidden private data, and safe saving (no double booking). |
| **v1, after v0 works** | The difficult cases: angry customers, discount requests, off-topic questions, changes of mind, and failures of the AI or the TMS. |

**What we need from you:** approve this plan, and answer the six questions in section 12. Each one has a recommendation.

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
| Address issue | Asks for the house line, landmark and pincode. Checks the pincode. | "Flat 7, Example Heights, near Blue Clock Tower, 40001" → "This pincode is not correct" → "400001" → repeats the address → "Yes" | `address` only, no slot |
| COD not ready | Offers online payment or a later slot | "Online payment karna hai" → "Switch to online payment?" → "Haan" | `payment-mode`, or `reattempt` |
| Refused or not ordered | Confirms once and does not argue | "I never ordered this" → "Return the parcel?" → "Yes" | `rto` |
| Unknown reason | Uses the not reachable flow | | `reattempt` |

**Attempt number.** The TMS record says which attempt failed (`attempt_no`).

| `attempt_no` | Who handles it |
|---|---|
| 1 or 2 | The agent, with the flows above |
| 3 or more | Staff. The agent sends one message: "Our team will contact you about this delivery." It asks nothing and writes nothing to the TMS. The case goes to the staff list. STOP still works. |

The customer can change the flow. Example: "Wait, my brother ordered it" stops the return, and the agent asks for a slot.

### Special messages

| Message | What the agent does |
|---|---|
| STOP, in any language | Calls opt-out at once, confirms once, then sends nothing more |
| "Stop fooling me, you liars" | This is anger, not an opt-out. Closes politely and offers the operations team. No write. |
| "Who won the match?" | Goes back to the delivery question |
| "Give me 20% off" | Says that it cannot promise this. Offers a new delivery or a return. |
| "I want to talk to a person" | Hands over to staff |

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
- For all other messages, code first replaces phone numbers, long numbers, emails, and the name and address from the TMS record. Then the AI gets the text.
- Logs hold only IDs and error codes. The database holds the full chat, because staff need to read it.

**The gap that remains:** a customer can type an address when the agent did not ask for one, and use no pincode and no address word. Example: "I am at Example Heights now, come tomorrow". Code cannot recognise this, so the AI gets the place name. The same can happen with another person's name, such as a neighbour. We can make this rare, but not impossible.

**The cost of this rule:** after the agent asks for an address, the AI cannot help with a different request, such as "can I pay online?". See question 6 in section 12.

## 5. Date and slot checks

- Allowed: today to today + 3 calendar days in India time. No Sunday. No slot that has ended (12 pm, 4 pm, 8 pm).
- If the day is not allowed, the agent says why and offers the nearest day that is allowed.
- Code checks again just before the write. Example: the customer picks "today, morning" at 11:50 and says yes at 12:05. The agent offers a new slot.
- **Suggestion, not decided yet:** after three bookings for one parcel in the chat, staff take over. The TMS has no limit of its own. This is separate from the attempt number in section 2: it counts how often the customer changes the slot, not how often a delivery fails. See question 5 in section 12.

## 6. The A to B to A fix

Problem: the customer picks morning, changes to evening, then changes back to morning. The third request has the same key as the first one, so the TMS ignores it and evening stays.

Fix: we count the finished writes for each parcel and action, and add the count to the key.

- A lost response does not change the count, so the retry uses the same key. No double booking.
- A real change does change the count, so the TMS accepts it.
- If the customer asks for the slot that is already booked, we do not write again.

After a return, staff handle any change. A second switch to online payment is blocked.

## 7. When something fails

| Failure | What happens |
|---|---|
| The TMS is slow or returns errors | The TMS client already tries up to 6 times with the same key |
| The TMS still fails | The agent tells the customer that the team will complete it. Staff get the case, with a note that the write may have happened. |
| Opt-out fails in the TMS | We still stop all messages. Staff get the case. |
| The AI fails or gives an empty answer | Up to 3 tries, then staff. STOP, yes and no still work. |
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
| `writes` | Finished TMS writes, for the key count and the booking limit |

## 10. Files

| File | Job | State |
|---|---|---|
| `src/settings.js` | Slot end times, attempt limit, booking limit, reminder time | Draft, not committed |
| `src/dates.js` | Date and slot checks | Draft, no unit tests yet |
| `src/text.js` | Masking, address reading, STOP, yes and no, language | Draft, no unit tests yet. It still masks addresses word by word, so it must change to the rule in section 4. |
| `src/llm.js` | AI call and answer check | To add |
| `src/replies.js` | Fixed replies in four languages | To add |
| `src/store.js` | SQLite | To add |
| `src/agent.js` | Conversation steps | To add |
| `src/tms.js` | Add the count to the key | To change |
| `src/server.js`, `src/index.js` | Eval endpoints, start-up | To change |

One quick check of the `text.js` draft against the 300 sample conversations: it read all 55 addresses correctly, and found the right language and every STOP. The samples repeat a small set of sentences, so this does not prove that it handles new wording.

## 11. Build order and proof

### v0: the basic flow

| Step | Build | Proof |
|---|---|---|
| 1 | Date checks, address reading, hidden private data, STOP | Unit tests: Sunday, past slot, too far ahead, addresses in four languages, and no AI call for a message that looks like an address |
| 2 | Safe saving: the same key on a retry, and the A to B to A fix | Unit tests: a lost response books once, and A to B to A reaches the TMS three times |
| 3 | AI client, storage, replies, and the basic flow for all five reasons | Unit tests with a fake AI and a fake TMS. No write happens before "yes". `attempt_no` 3 goes to staff with no write. |
| 4 | The two eval endpoints | Unit tests: exact response shapes, 404 when off, reply only after the write |
| 5 | **Real test of v0** | All five reasons and STOP through the endpoints, with the real AI and the TMS sandbox. All four languages are used. Read each parcel again from the TMS. |

In v0, if the AI or the TMS fails, or a message is not clear, the agent hands over to staff. It never guesses.

**v0 is done when step 5 passes. I show you the result before v1.**

### v1: the difficult cases

| Step | Build | Proof |
|---|---|---|
| 6 | Abuse, discount or refund requests, off-topic questions | Unit tests: polite reply, no promise, no write |
| 7 | Change of mind, blocks after a return, booking limit, second check just before the write | Unit tests for each one |
| 8 | Better failure handling: ask again when a reply is not clear, AI retries, notes for staff, two messages at once | Unit tests with a broken AI and a broken TMS |
| 9 | Sample test | About 40 of the 300 conversations, in four languages. Report every failure. |

Small local commits after each step. No push and no deployment without your yes.

Not in this phase: the full 300-conversation test, the staff console, the poller, and deployment.

## 12. Decisions for you

| # | Question | Recommendation |
|---|---|---|
| 1 | The customer asks for a day that is not allowed, such as Sunday. Offer the nearest day, or only ask again? | **Offer the nearest day.** The customer can answer "yes", so the chat is shorter. |
| 2 | The TMS record has no language (about 3 in 10 sample cases). Which language opens the chat? | **English.** The agent changes to the customer's language after the first reply. |
| 3 | STOP: block only this parcel, or every parcel with the same phone number? | **Only this parcel in the sandbox**, because the test parcels we created share one phone number, so one STOP would block other tests. **Before real customers, block the phone number**, because the legal rule is about the person. |
| 4 | A customer has no landmark. Refuse the address, or save it without one? | **Ask once, then save without it.** The TMS accepts this. |
| 5 | How many times can a customer book a slot for one parcel in the chat? | **Three, then staff take over.** This is my suggestion. The client gave no number. |
| 6 | The agent asked for an address, but the customer writes something else, such as "can I pay online?". Can the AI read it? | **Yes, but only if every word is on our list of everyday words.** An address almost always has a word that is not on the list, so it stays on our server. The strict choice is "never": it is safer, but the agent asks for the address again and then hands over to staff. |
