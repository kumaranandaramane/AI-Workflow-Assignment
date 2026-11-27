const PaymentEvent = require("../models/PaymentEvent");

async function recordEvent({ eventKey, transactionId, type, source, payload }) {
  try {
    return await PaymentEvent.create({ eventKey, transactionId, type, source, payload });
  } catch (err) {
    if (err.code === 11000) return null; // idempotent duplicate event
    throw err;
  }
}

module.exports = { recordEvent };
