const mongoose = require("mongoose");

const BankEmailLogSchema = new mongoose.Schema({
  idempotencyKey: { type: String, required: true, unique: true },
  transactionId: { type: String, required: true, index: true },
  recipient: { type: String, required: true },
  subject: { type: String, required: true },
  status: { type: String, enum: ["SENDING", "SENT", "FAILED"], default: "SENDING", index: true },
  messageId: String,
  sentAt: Date,
  error: String
}, { timestamps: true });

module.exports = mongoose.model("BankEmailLog", BankEmailLogSchema);
