const mongoose = require("mongoose");

const PaymentEventSchema = new mongoose.Schema({
  eventKey: { type: String, required: true, unique: true },
  transactionId: { type: String, required: true, index: true },
  type: { type: String, required: true, index: true },
  source: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  occurredAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model("PaymentEvent", PaymentEventSchema);
