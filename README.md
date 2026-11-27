# AI Payment Monitoring – Node.js Starter

A standalone Node.js/Express + MongoDB starter for detecting gateway late-success events, tracking bank refund confirmations, and alerting payment operations.

## Important behavior

- A gateway timeout is recorded as `PENDING` / `TIMEOUT`, **not as a confirmed gateway failure**.
- Gateway payment status, bank enquiry response, and bank refund status are stored separately.
- A gateway `SUCCESS` received after timeout creates a `LATE_SUCCESS` event and an urgent review case.
- The system does **not** initiate bank refunds. Your bank owns that process.
- The system does not claim a refund happened until a verified bank confirmation is recorded.
- AI-style risk scoring in this starter is deterministic rules, not a trained ML model or LLM. This is intentional for financial correctness.

## Requirements

- Node.js 16.20.2+
- MongoDB 5+
- npm

## Setup

```bash
npm install
cp .env.example .env
# Update MONGODB_URI and optional SMTP settings
npm run dev
```

Start the persistent reconciliation worker in a second terminal:

```bash
npm run worker
```

Health check:

```bash
curl http://localhost:4000/health
```

## Main APIs

### Create a payment record
`POST /api/payments`

```json
{
  "transactionId": "TXN10001",
  "amount": 500,
  "currency": "INR",
  "customerReference": "CUSTOMER-001",
  "gateway": "example-gateway"
}
```

### Record gateway timeout
`POST /api/payments/TXN10001/timeout`

```json
{ "reason": "Gateway did not respond within 120 seconds" }
```

### Bank enquiry result
`POST /api/payments/TXN10001/bank-enquiry`

```json
{ "responseStatus": "FAILED", "responseCode": "79" }
```

This records what your API told the bank. It does not assert that a refund completed.

### Gateway callback
`POST /api/gateway/callback`

```json
{
  "transactionId": "TXN10001",
  "gatewayTransactionId": "GW-9001",
  "status": "SUCCESS",
  "amount": 500,
  "currency": "INR",
  "eventId": "gateway-event-unique-001"
}
```

The example callback route is a development adapter. Before production, implement the gateway's actual signature verification, replay protection, amount/currency validation, and callback contract.

### Record bank refund confirmation
`POST /api/bank-refunds/confirm`

```json
{
  "transactionId": "TXN10001",
  "amount": 500,
  "bankRefundReference": "BANK-REF-123",
  "emailMessageId": "mail-provider-message-id",
  "confirmedAt": "2026-11-26T10:00:00.000Z",
  "source": "MANUAL_VERIFIED_EMAIL"
}
```

This endpoint is for a verified bank email or trusted internal process. Do not expose it publicly without strong authentication and authorization.

### List review cases
`GET /api/monitoring/cases?status=OPEN`

### Get payment
`GET /api/payments/TXN10001`

## Status model

- `gatewayStatus`: `UNKNOWN`, `PROCESSING`, `PENDING`, `SUCCESS`, `FAILED`
- `bankEnquiryStatus`: `NOT_REQUESTED`, `PENDING`, `SUCCESS`, `FAILED`
- `bankRefundStatus`: `UNKNOWN`, `AUTO_REFUND_EXPECTED`, `REFUNDED`, `NOT_REFUNDED`, `NOT_APPLICABLE`
- `investigationStatus`: `NOT_REQUIRED`, `OPEN`, `BANK_CONTACTED`, `REFUND_CONFIRMED`, `CLOSED`

A timeout followed by gateway success is a high-priority review case. It is not proof of a completed bank refund. The bank confirmation is separate evidence.

## Production integration checklist

1. Replace the development gateway callback adapter with the real gateway callback format and signature verification.
2. Verify gateway transaction ID, amount, currency, merchant account and final status with the gateway's authoritative enquiry API where available.
3. Use unique indexes and idempotency keys; callback retries must not create duplicate events or alerts.
4. Protect admin and bank-refund endpoints with authentication, role-based authorization, audit logging and network restrictions.
5. Connect the bank mailbox using an approved email API/connector. Validate sender identity and message authenticity, parse the bank's exact template, deduplicate by provider message ID, and send uncertain matches to manual review.
6. Ask the bank whether it can support a `PENDING` enquiry response, refund grace period, or a mechanism to hold an automatic refund. Without bank cooperation, your server cannot stop an automatic refund already triggered.
7. Use a durable queue/outbox (Kafka, RabbitMQ, or another broker) for reliable event delivery at scale. The included MongoDB worker is a simple starter.
8. Add monitoring, alert delivery retries, retention policies, encryption, secrets management, and reconciliation reports.
9. Do not let an AI model change financial statuses, initiate refunds, or override gateway/bank evidence. AI can prioritize and explain; deterministic services make state changes.

## Folder structure

```text
src/
  app.js
  server.js
  config/
  models/
  routes/
  controllers/
  services/
  workers/
```

## Disclaimer

This is an integration-ready starter, not a certified payment system. Test against gateway and bank sandbox environments before production.


## Bank email integration (outgoing + incoming)

### Outgoing: automatic email to bank after late gateway SUCCESS
The gateway callback handler calls `bankEmail.service.js` after it detects a late SUCCESS (previous timeout/PENDING or bank enquiry FAILED). It sends a verification/hold-request email automatically, without admin approval, only when BOTH settings are configured:

```env
BANK_REFUND_EMAIL_ENABLED=true
BANK_REFUND_EMAIL_TO=official-refund-operations-address@bank.example
```

It uses the existing SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ALERT_FROM`). The recipient is intentionally blank and the feature is disabled by default because the official bank email address has not yet been provided. Until then, the service logs that the email was skipped; it does not guess a bank address. Each transaction has an idempotency key to avoid repeated bank requests on duplicate callbacks. Email send attempts are recorded in `BankEmailLog`.

The email asks the bank to verify whether its automatic refund has been initiated/completed and, if not yet processed, whether it can be held under the bank's procedure. It does not request a second debit or authorize a refund. SMTP acceptance is not proof that the bank received/read/acted on the email.

### Incoming: read bank refund confirmation emails (optional)
The IMAP listener is implemented in `src/workers/bankEmail.listener.js`. Configure a dedicated mailbox or approved mailbox access:

```env
BANK_IMAP_HOST=imap.gmail.com
BANK_IMAP_PORT=993
BANK_IMAP_SECURE=true
BANK_IMAP_USER=your-mailbox@gmail.com
BANK_IMAP_PASS=your-mailbox-app-password
BANK_ALLOWED_SENDERS=bank-notifications@bank.example
BANK_IMAP_POLL_INTERVAL_MS=60000
```

Start it separately with `npm run bank-email-listener`. The parser expects a message containing a transaction ID, refund amount, and bank refund reference. It checks the sender against `BANK_ALLOWED_SENDERS`, matches transaction ID and amount in MongoDB, and stores matching confirmations as `PENDING_REVIEW`. It does NOT automatically mark the refund as confirmed. An authorized reviewer must verify the message using the existing `POST /api/bank-refunds/:id/verify` endpoint. Configure the bank's actual email template and sender allowlist before use; unmatched formats are logged for manual handling.

### Security and production notes
- The current starter's admin verification endpoint is not protected. Add authentication, authorization and audit logging before exposing it.
- Use a dedicated bank communication mailbox, TLS, app passwords/OAuth where supported, and a strict sender allowlist. Sender address matching alone is not cryptographic proof; validate bank email authentication/signatures and confirm refunds through an approved bank channel.
- Do not enable automatic outgoing email until the bank confirms the correct recipient and approved wording/process.
- Automatic email does not guarantee a bank refund can be stopped. The bank controls its refund process.
- The generic email parser is a starter. Adapt its patterns to the bank's real confirmation template and test with sanitized sample emails.
