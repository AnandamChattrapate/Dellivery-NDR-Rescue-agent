# Decisions and traps

Read this before you change the agent or the TMS client.

## Decisions

| # | Topic | Decision | Status |
|---|---|---|---|
| 1 | AI model | Claude Haiku 5.5 through RapidRouter (`anthropic/claude-haiku-5-5`), for now. If it fails twice, GPT-6 Luna (`openai/gpt-6-luna`) reads the message. | Decided 25 Dec 2026. Second model added 27 Dec 2026. |
| 2 | Wait before the one reminder | 24 hours of silence (`REMINDER_MINUTES`). After 24 more hours, staff get the case (`STAFF_AFTER_MINUTES`). So the customer gets two messages, and staff still have a day before the 3-day limit that we assume. | Changed 27 Dec 2026. Before, the reminder went out 48 hours after the failure, and staff got the case 4 hours later. Ask Ritu for the real deadline. |
| 3 | Who takes hand-offs at night | The agent still replies at night. A case that needs a person waits in the console for the morning shift. | Decided 25 Dec 2026, as a setting. Confirm with Ritu. |
| 4 | Book a slot after an address fix or a switch to online payment? | Yes. The agent saves the change first, then asks for the day and books it. The sample conversations end when the change is saved, so they still pass. | Changed 27 Dec 2026. Before, staff booked the slot. |
| 5 | When does each slot end? | Morning 12 pm, afternoon 4 pm, evening 8 pm (IST). | Decided 25 Dec 2026, as a setting. Confirm with Karan. |
| 6 | The delivery fails again | Treat it as a new case with a new date window. The agent handles failures of attempts 1 and 2. The desk takes over after attempt 3 fails. | Decided 25 Dec 2026, as a setting. Confirm with Ritu. |
| 7 | No reply after the reminder | The desk takes over (client rule). Suggested: the agent never returns a parcel because of silence. Ask Ritu when the desk should return it. | **Partly open** |
| 8 | The customer moves to another city | Send the case to staff. The agent promises no date and writes nothing to the TMS. Code compares the first three digits of the old and new pincodes. | Decided 25 Dec 2026, as a setting (`CITY_CHANGE_TO_STAFF`) |
| 9 | The customer asks for Sunday | Say that we do not deliver on Sunday. Offer Monday if the date window allows it, otherwise Saturday. | Decided 25 Dec 2026 |
| 10 | The customer's language is not known | Start in English. Then use the language of the customer's reply. | Decided 25 Dec 2026 |
| 11 | New address and new date in one chat | Handle both. Book only a date that the customer gives. A move to another city follows decision 8. | Decided 26 Dec 2026 |
| 12 | What happens after STOP | Call opt-out and confirm once. Say that the order is not cancelled. Then stay silent, even if the customer writes again. Staff see the new message and the earlier chat. | Decided 26 Dec 2026. Follows the client brief. |
| 13 | What STOP covers | One parcel in the sandbox, because test parcels share a phone number. The phone number for real customers. | Decided 26 Dec 2026 |
| 14 | No landmark | Ask once with "Could you please share a landmark near your house?", then save without it. | Decided 26 Dec 2026 |
| 15 | Booking limit | One booking and three changes. The fourth change goes to staff. | Decided 26 Dec 2026, as a setting |
| 16 | What the AI can read | Never a message that looks like an address. In every other message, hide each word that is not on the common-word list. After an address request, send the reply only if every word is on the list. | Decided 26 Dec 2026 |
| 17 | The customer asks about privacy | "We use your details only for this delivery. Our team and the courier can see them." Never say that data is not stored or not shared. | Decided 26 Dec 2026 |

## Assumptions for the walkthrough

We cannot ask the client, so we follow the written brief and note each assumption here.

| Topic | What the brief says | What we assumed, and why |
|---|---|---|
| STOP | Customers who say STOP "must not be messaged again" | Silence also applies when the customer writes first. We considered a reply in that case, but the brief gives no exception. Staff see the message, so the customer still gets help. |
| STOP and the order | Nothing | STOP ends messages. It does not cancel the delivery. |
| Privacy question | No phone numbers or addresses in third-party AI logs | We say who sees the details. We do not say that nothing is stored, because we store the chat for staff. |
| Move to another city | Nothing | Staff handle it. The TMS accepts it, but we do not know if the courier can deliver there in time. |
| Booking changes | Never double-book | Three changes are allowed, then staff take over. The brief gives no number. |
| A customer asks for a person | Nothing | The agent offers help once, because it can fix most cases at once. A second request always goes to staff. Decided 27 Dec 2026. |
| Third failed attempt | Nothing | Staff take over. The brief gives no number. |
| Test server | Nothing | The city rule is off there (`CITY_CHANGE_TO_STAFF=0`), because every parcel that a test creates starts in Mumbai. The new address gets the city of its pincode. If the agent does not know the city, staff handle it. Real customers need the rule on. |
| Reminder time | One reminder, no time given | After 24 hours of silence. The brief and the TMS give no deadline for a return, so 3 days is our assumption. The text says that the parcel *may* go back, and gives no time. The agent first checks that the TMS still shows a failed delivery. |
| A reply after the handover for silence | Nothing | The agent takes the case back, unless a person took it over. |
| Cases from before the first start | Nothing | The agent does not message a case that failed more than 30 minutes before the first read. The desk already works on it. |
| Rescued | "I see how many we rescued" | A new slot, address or online payment is saved in the TMS. The sandbox does not show deliveries, so the console says so. |
| Staff sign-in | Nothing | One shared password, and each person types a name. Real use needs the client's own sign-in. |
| Cost in rupees | "More than ten rupees" needs a story | 90 rupees for a dollar, as a setting. It counts only the AI cost. |
| Silence after the reminder | The case goes to the NDR desk | The agent never returns a parcel because of silence. |

## Rules from the client

- Send the first message within 30 minutes of the failed delivery.
- Send one reminder at most. Then the case goes to the NDR desk.
- After STOP, confirm once, call the opt-out endpoint, and never message the customer again.
- Never offer a refund, a discount, or free delivery.
- Check the pincode before you write an address.
- Do not send customer phone numbers or addresses to an AI service.
- Target: a median time to resolve under 2 hours.

## Traps

Tested on the TMS sandbox or RapidRouter on 25 Dec 2026.

| Trap | What we must do |
|---|---|
| The TMS accepts a slot that has already passed. At 4 pm it accepted "today, morning". | Block past slots in our code. |
| The date window counts from the day of booking, not the day of failure. It covers today to today + 3 calendar days in IST, without Sundays. | Calculate the window when the customer replies, and again just before the write. |
| The TMS can save a write and lose the response. | Retry with the same `Idempotency-Key`. Done in `src/tms.js`. |
| With a used key, the TMS reports success but ignores new details. | Include the details in the key. Done in `src/tms.js`. |
| A change from slot A to B and back to A reuses the first key, so the last change is ignored. | Handle this in the agent. **Not done.** |
| The TMS sets no booking limit. It accepted five different bookings for one parcel. | Count bookings in our code. |
| The TMS accepts a new booking after a confirmed return. | Block it in our code. |
| After an opt-out, the TMS rejects a booking with `409 OPTED_OUT`. | Expect this error. Do not retry it. |
| The TMS does not expire old cases. A case was still open 119 hours after the failure, with no other event. | Track deadlines in our code. |
| A case leaves the open list after a booking or a return. It stays open after an address update, a prepaid switch, or an opt-out. | Remember handled cases, so the poller does not message the customer again. |
| `?awb=` ignores the `status` filter. | Do not use both to check whether a case is open. |
| New cases appear on the last page of the NDR list. A full read takes 40 pages, which is more than one minute of the request limit. | The poller reads the last page first. |
| The TMS saves an address without a landmark, and with a pincode from another city. | The agent asks for the landmark. It shows the full address in the confirmation. |
| The TMS refuses a very short house line, such as `12A`. | Ask for the street or building too. |
| The TMS accepts a move to another city, such as Mumbai to Delhi, and a slot for the next morning. | Send a city change to staff. See decision 8. |
| After a return, the TMS still accepts address and payment changes. | Block them in our code. |
| After an opt-out, the TMS rejects every other write. | If a customer confirms a change and sends STOP, finish the confirmed change first. |
| A case can have an unknown failure reason. | Use the "not reachable" flow as the default. |
| A new key always books again, even for the same parcel. | Write only after the customer confirms. |
| The status stays `NDR` after an address update or a prepaid switch. | Do not use the status alone to decide that a case is solved. |
| Haiku can return an empty reply when thinking uses up `max_tokens`. | Send `reasoning_effort: "low"` and treat an empty reply as a failure. |
| `POST /v1/sandbox/ndr` always creates a parcel in Mumbai (400013). A test that gives such a parcel a pincode in another city looks like a move. | Decision 8 sends it to staff, with no write. Set `CITY_CHANGE_TO_STAFF=0` if a test must save it. |
| The payment mode is `PREPAID_PENDING` after a switch to online payment. | Do not wait for `PREPAID`. |
| RapidRouter sees every prompt, as well as the model provider. | Remove names, phone numbers, and addresses before each call. |

## Not testable on the sandbox

- A second failure of the same parcel. The sandbox always creates a new parcel. In the client's data, every parcel has one case, on attempt 1 or 2.
- What the courier does after an address update without a new slot. Ask Karan.
