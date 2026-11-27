const mongoose = require("mongoose");

const BankRefundConfirmationSchema = new mongoose.Schema({
  transactionId: { type: String, required: true, index: true },
  amount: { type: Number, required: true },
  bankRefundReference: { type: String, required: true },
  emailMessageId: { type: String, required: true, unique: true },
  confirmedAt: { type: Date, required: true },
  source: { type: String, default: "MANUAL_VERIFIED_EMAIL" },
  verificationStatus: {
    type: String,
    enum: ["PENDING_REVIEW", "VERIFIED", "REJECTED"],
    default: "PENDING_REVIEW"
  }
}, { timestamps: true });

module.exports = mongoose.model("BankRefundConfirmation", BankRefundConfirmationSchema);
