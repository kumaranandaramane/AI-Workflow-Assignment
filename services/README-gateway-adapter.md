# Gateway adapter integration

Implement the actual gateway enquiry/callback adapter here before production.

Required controls:
- Verify callback signature/HMAC using the gateway's documented algorithm.
- Reject stale/replayed callback timestamps where supported.
- Validate merchant ID, transaction ID, amount, currency and gateway transaction reference.
- Query the gateway's status API for ambiguous/late transactions.
- Never initiate a second charge merely because the first request timed out.
- Use gateway idempotency/reference semantics for safe retries.
- Persist raw gateway response securely with sensitive data redacted.
