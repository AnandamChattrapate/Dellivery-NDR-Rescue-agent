# TMS test plan

Goal: know how the TMS behaves, so that the agent does not depend on guesses.
All tests use new test parcels on our own sandbox key.

## Part 1: TMS tests

### Read
- R1 No key, and a wrong key
- R2 Page size above 50, page past the end, unknown status
- R3 Unknown parcel
- R4 Where a new case appears in the list: first page or last page
- R5 More than 30 requests in a minute

### New slot
- S1 Normal booking, date window, Sunday, past slot (done, see `decisions.md`)
- S2 Missing date, missing slot, wrong date format, impossible date, `Morning` with a capital letter
- S3 Same booking sent twice without an idempotency key
- S4 Same key on two different parcels
- S5 Same key sent twice at the same moment

### Address
- A1 Normal update, with Hindi and Tamil text
- A2 Pincode that is not served, too short, or not a number
- A3 Missing landmark, missing house line
- A4 Pincode of a different city
- A5 Address change after a booking: does the slot stay?

### Payment
- P1 Normal switch, and the switch sent twice
- P2 Wrong mode
- P3 Switch after a booking, and booking after a switch

### Return
- T1 Return without a reason
- T2 Return after a booking
- T3 Address change and prepaid switch after a return

### Stop
- O1 Stop sent twice
- O2 Stop after a booking: does the slot stay?
- O3 Address, prepaid, and return after a stop

### Bad input
- B1 Write to an unknown parcel
- B2 Body that is not JSON

## Part 2: gaps found in review

The review compared Part 1 with every endpoint in the API docs, every rule from the client, and every outcome in the sample conversations. It added these tests:

- G1 Pincode check: served, not served, and wrong format. Does its answer match the address write?
- G2 Same key used for two different actions on one parcel
- G3 A write that fails validation, then a corrected write with the same key
- G4 Case with an unknown failure reason

Added after a question in the plan review:

- C1 Address change to a different city
- C2 Address change, then a new date
- C3 New date, then an address change
- C4 Address change to a pincode that is not served, after a booking

Not possible on the sandbox: a second failure of the same parcel, time passing, and a lost response on demand. We simulate the lost response in `test/tms.test.js`.
Not tested: the webhook. The client says it drops events, so we poll.

## Results, 25 Dec 2026

| Test | Result |
|---|---|
| R1 | Both return 401. |
| R2 | A page never has more than 50 rows. A page past the end is empty. An unknown status returns 0 rows, not an error. |
| R3 | The NDR list returns 0 rows. The shipment and write calls return 404. |
| R4 | **A new case appears on the last page.** |
| R5 | 40 calls at once: 30 were counted, including one that failed with a 500. The other 10 returned 429 with `Retry-After`. |
| S2 | All five return 422. `Morning` with a capital letter is refused. |
| S3 | **Two bookings.** Without a key there is no protection. |
| S4 | **The TMS returns 200 with the first parcel's data. The second parcel is not booked.** |
| S5 | One booking. |
| A1 | Hindi and Tamil text is saved intact. |
| A2 | 422 `NOT_SERVICEABLE` or `BAD_PINCODE`. |
| A3 | **A missing landmark is accepted.** A missing house line returns 422. So does a very short one: `12A` is refused and `12, A` is accepted. |
| A4 | **Accepted.** The TMS does not compare the city and the pincode. |
| A5 | The slot stays. |
| P1 | Accepted. With two different keys, the customer gets **two payment links**. |
| P2 | 422 `BAD_MODE`. |
| P3 | Both orders work. The slot and the payment mode both stay. |
| T1, T2 | Accepted without a reason. The status becomes `RTO_CONFIRMED`, but the old slot stays in the record. |
| T3 | **Both are accepted**, and the status stays `RTO_CONFIRMED`. |
| O1 | Accepted. |
| O2 | The booked slot stays. |
| O3 | All three return 409 `OPTED_OUT`. |
| B1, B2 | 404 and 400. |
| G1 | The pincode check matches the write. The check returns 404 for letters. |
| G2 | **The TMS returns 200, but the second action is not done.** |
| G3 | The corrected write works. A failed write does not use up the key. |
| G4 | An unknown reason is **accepted** and saved as it is. |
| C1 | **Mumbai to Delhi is accepted**, when the TMS serves the new pincode. |
| C2, C3 | An address change and a new date on one parcel both work, in either order. The TMS also accepts the next morning for the new city. |
| C4 | A pincode that is not served returns 422. The saved address and slot do not change. |

## Part 3: agent tests, after the agent exists

- Normal: each failure reason in English, Hinglish, Hindi, and Tamil
- Unclear reply: "ok", "later", "call me", a date without a time, a time without a date
- Invalid choice: Sunday, a past slot, more than 3 days ahead, a pincode that is not served
- Change of mind: before the confirmation, after the booking, and slot A to B to A
- "No" to the confirmation, or a new detail in place of "yes"
- STOP at any point, in every language, and a message after STOP
- Abuse, off-topic questions, requests for a discount or refund
- "I never ordered this", then "wait, my brother ordered it"
- Instructions to the AI inside a message
- Two messages sent at once
- Phone number or address in the message: it must not reach the AI service or the logs
- Empty or broken AI reply, AI service down, TMS down
- No reply, reply after the reminder, reply after staff take over
