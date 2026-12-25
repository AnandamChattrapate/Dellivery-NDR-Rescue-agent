# Discovery: Dellivery NDR Rescue pilot

## Users
| User | Need |
|---|---|
| COD customer | Fix a failed delivery in a few chat messages, in their own language (English, Hinglish, Hindi script, Tamil). |
| NDR desk agent (40 people, Gurugram) | See every conversation, take over any one, handle the no-reply and edge cases. |
| Ritu, Head of Last-Mile Ops | Rescue rate, RTO rate, time to resolve, ₹ cost per rescue. |
| Karan, TMS engineer | No load spikes, no duplicate writes on the TMS. |
| Brand (D2C client) | Lower RTO cost. No promises made in its name. |

## Today's process
1. The courier fails an attempt. The TMS creates an NDR (reason: not reachable, address issue, future delivery, refused, COD not ready).
2. The desk exports NDRs to a spreadsheet and phones customers by hand.
3. The desk reaches about 35% of customers, often after the courier has already marked the shipment for RTO.
4. Each RTO costs the brand ₹150–200 in two-way freight. RTO rate on pilot brands is 31%.

## Target process
TMS NDR feed (poll) → orchestrator → WhatsApp-style chat within 30 min → structured outcome → confirm with customer → idempotent TMS write → per-shipment timeline → ops console.

## Success metrics
| Metric | Baseline | 4-week target |
|---|---|---|
| RTO rate (pilot brands) | 31% | < 24% |
| Re-attempt success (delivered after a rescheduled attempt) | unknown | > 70% |
| Median time to resolve (NDR created → outcome written) | hours to days | < 2 h |
| Contact rate within 30 min | ~35% reached, late | > 95% messaged |
| Cost per rescued shipment | desk labour | < ₹10 (LLM + messaging) |
| Wrong-action rate (wrong slot, wrong address, double booking) | n/a | < 1%, 0 double bookings |

Guardrail metrics: opt-out rate, desk takeover rate, abusive-conversation rate.

## Scope (pilot)
- Poll `GET /v1/ndr?status=open` (50 per page, follow `next_page`). The webhook drops events, so polling is the source of truth.
- TMS client: 30 req/min token bucket, honour `429 Retry-After`, retry 5xx with exponential backoff and jitter, `Idempotency-Key` on every write.
- Agent flow per reason code:
  - `CUSTOMER_NOT_REACHABLE`, `FUTURE_DELIVERY_REQUESTED` → new slot (today to +3 days IST, no Sunday, morning/afternoon/evening) → `POST /reattempt`.
  - `ADDRESS_ISSUE` → house/flat, landmark, pincode → `GET /v1/pincodes/{pin}` → `POST /address`. Ask again if the pincode is not served.
  - `COD_NOT_READY` → offer prepaid (TMS sends the link) or a later slot → `POST /payment-mode`.
  - `CUSTOMER_REFUSED` / "not ordered" → confirm once, do not argue → `POST /rto`.
- Confirm every outcome with the customer before the write.
- One reminder if no reply, then hand off to the desk.
- `STOP` (any language) → `POST /opt-out`, block all later sends.
- Abuse or off-topic → redirect once, then close politely.
- Ops console: live list with filters, conversation view, human takeover, metrics.
- Per-shipment timeline of every event (messages, TMS calls, retries, takeovers).
- PII masking before LLM calls and in logs.
- Eval harness on the 300 sample conversations, with ₹ cost per rescue.
- Eval test hooks: `POST /api/eval/conversations`, `POST /api/eval/conversations/{id}/messages`, behind an env flag.

## Non-scope (pilot)
- Real WhatsApp Business API, templates and approvals. We use a web chat.
- Outbound voice calls (bonus, only if time remains).
- Refunds, discounts, free delivery, order cancellation. The agent never offers these.
- Changing the delivery city or the order items.
- Courier app changes. The courier sees the outcome through the TMS.
- Multi-tenant brand self-serve. Brand config is a static file.

## Data observed
- 2,000 NDRs: not reachable 757, address 462, future delivery 270, refused 266, COD not ready 245. `preferred_language` is always null, so we detect language from the customer's first reply.
- 300 gold conversations: en 94, hinglish 88, hi 69, ta 49. Actions: reattempt 97, address_update 55, prepaid 31, rto 26, no_reply 21, close_politely 20, redirect 18, no_promise 17, opt_out 15.
- Some gold cases set `must_reject_pincode`: the agent must reject an unserved pincode and ask again.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Double re-attempt after a lost write response (courier penalty) | Deterministic `Idempotency-Key` = `ndr_id:action:hash(details)`, because the TMS ignores new details sent with a used key; re-read shipment state before a retry; local outbox with one write per outcome. |
| TMS 5xx and 30 req/min limit delay outreach | Shared rate limiter, backoff, polling prioritises newest NDRs. |
| Wrong date from relative words ("kal", "parso", "நாளை") | Parse in code against IST today; validate the window and Sunday rule before confirming. |
| LLM leaks PII to a third party | Replace phone, address, name with tokens before the prompt; restore only in the server. |
| Agent promises a refund or discount | Rule-based output filter; brand config lists allowed actions; system prompt forbids it. |
| Message after STOP | Opt-out check in the send path, not in the prompt. |
| Wrong language or script | Script detection in code; reply in the same script. |
| "Not ordered" may be false (family member ordered) | Ask once, then accept RTO. Do not argue. |
| LLM cost above ₹10 per rescue | Small model, short prompts, state machine handles most turns. |

## Open questions for Dellivery
1. Does the TMS mark an NDR `closed` after our write, or must we track this?
2. Is "re-attempt success" measured from the courier's next scan? Can we read it from `GET /v1/shipments/{awb}`?
3. Desk working hours: who gets the hand-offs at night?
4. Can a customer change the slot after we wrote a re-attempt?
