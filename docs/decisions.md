# Decisions and traps

Read this before you change the agent or the TMS client.

## Decisions

| # | Topic | Decision | Status |
|---|---|---|---|
| 1 | AI model | Claude Haiku 5.5 through RapidRouter (`anthropic/claude-haiku-5-5`), for now | Decided 25 Dec 2026 |
| 2 | Wait before the one reminder | 30 minutes suggested | **On hold** |
| 3 | Who takes hand-offs at night | The agent still replies at night. A case that needs a person waits in the console for the morning shift. | Decided 25 Dec 2026, as a setting. Confirm with Ritu. |
| 4 | Book a slot after an address fix? | No. The sample conversations expect only the address update. | Settled by the client's data |
| 5 | When does each slot end? | Morning 12 pm, afternoon 4 pm, evening 8 pm (IST). | Decided 25 Dec 2026, as a setting. Confirm with Karan. |
| 6 | The delivery fails again | Treat it as a new case with a new date window. The agent handles failures of attempts 1 and 2. The desk takes over after attempt 3 fails. | Decided 25 Dec 2026, as a setting. Confirm with Ritu. |
| 7 | No reply after the reminder | The desk takes over (client rule). Suggested: the agent never returns a parcel because of silence. Ask Ritu when the desk should return it. | **Partly open** |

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
| After a return, the TMS still accepts address and payment changes. | Block them in our code. |
| After an opt-out, the TMS rejects every other write. | If a customer confirms a change and sends STOP, finish the confirmed change first. |
| A case can have an unknown failure reason. | Use the "not reachable" flow as the default. |
| A new key always books again, even for the same parcel. | Write only after the customer confirms. |
| The status stays `NDR` after an address update or a prepaid switch. | Do not use the status alone to decide that a case is solved. |
| Haiku can return an empty reply when thinking uses up `max_tokens`. | Send `reasoning_effort: "low"` and treat an empty reply as a failure. |
| RapidRouter sees every prompt, as well as the model provider. | Remove names, phone numbers, and addresses before each call. |

## Not testable on the sandbox

- A second failure of the same parcel. The sandbox always creates a new parcel. In the client's data, every parcel has one case, on attempt 1 or 2.
- What the courier does after an address update without a new slot. Ask Karan.
