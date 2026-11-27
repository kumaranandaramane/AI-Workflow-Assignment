const mongoose = require("mongoose");

const PaymentSchema = new mongoose.Schema({
  transactionId: { type: String, required: true, unique: true, index: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: "INR" },
  customerReference: String,
  gateway: String,
  gatewayTransactionId: String,
  gatewayStatus: {
    type: String,
    enum: ["UNKNOWN", "PROCESSING", "PENDING", "SUCCESS", "FAILED"],
    default: "UNKNOWN",
    index: true
  },
  initialPaymentStatus: { type: String, default: "INITIATED" },
  bankEnquiryStatus: {
    type: String,
    enum: ["NOT_REQUESTED", "PENDING", "SUCCESS", "FAILED"],
    default: "NOT_REQUESTED"
  },
  bankEnquiryCode: String,
  bankRefundStatus: {
    type: String,
    enum: ["UNKNOWN", "AUTO_REFUND_EXPECTED", "REFUNDED", "NOT_REFUNDED", "NOT_APPLICABLE"],
    default: "UNKNOWN",
    index: true
  },
  lateSuccessDetected: { type: Boolean, default: false, index: true },
  riskLevel: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"], default: "LOW" },
  riskReasons: [{ type: String }],
  investigationStatus: {
    type: String,
    enum: ["NOT_REQUIRED", "OPEN", "BANK_CONTACTED", "REFUND_CONFIRMED", "CLOSED"],
    default: "NOT_REQUIRED",
    index: true
  },
  timedOutAt: Date,
  gatewaySucceededAt: Date,
  bankRefundConfirmedAt: Date,
  lastReconciledAt: Date,
  reconciliationAttempts: { type: Number, default: 0 }
}, { timestamps: true });

PaymentSchema.index({ gatewayStatus: 1, updatedAt: 1 });
PaymentSchema.index({ investigationStatus: 1, riskLevel: 1 });

module.exports = mongoose.model("Payment", PaymentSchema);
