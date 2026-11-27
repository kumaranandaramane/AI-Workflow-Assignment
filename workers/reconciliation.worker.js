require("dotenv").config();
const connectDB = require("../config/db");
const Payment = require("../models/Payment");
const { analyzePaymentRisk } = require("../services/risk.service");
const { sendAlert } = require("../services/notification.service");
const { recordEvent } = require("../services/event.service");

const interval = Number(process.env.WORKER_INTERVAL_MS || 15000);
const batchSize = Number(process.env.RECONCILIATION_BATCH_SIZE || 50);
const pendingAgeMinutes = Number(process.env.PENDING_AGE_MINUTES || 2);

async function runOnce() {
  const cutoff = new Date(Date.now() - pendingAgeMinutes * 60 * 1000);
  const payments = await Payment.find({
    gatewayStatus: "PENDING",
    updatedAt: { $lte: cutoff }
  }).sort({ updatedAt: 1 }).limit(batchSize);

  for (const payment of payments) {
    // This starter does not call a real gateway. Add the gateway's authenticated
    // enquiry API here. Do not blindly resubmit a payment request.
    payment.reconciliationAttempts += 1;
    payment.lastReconciledAt = new Date();

    const risk = analyzePaymentRisk(payment);
    payment.riskLevel = risk.riskLevel;
    payment.riskReasons = risk.reasons;
    await payment.save();

    await recordEvent({
      eventKey: `reconcile-check:${payment.transactionId}:${payment.reconciliationAttempts}`,
      transactionId: payment.transactionId,
      type: "RECONCILIATION_CHECK",
      source: "WORKER",
      payload: { attempt: payment.reconciliationAttempts, note: "Gateway enquiry adapter must be configured." }
    });

    if (payment.lateSuccessDetected || payment.bankEnquiryStatus === "FAILED") {
      await sendAlert(
        `[${risk.riskLevel}] Payment needs reconciliation: ${payment.transactionId}`,
        `Transaction ${payment.transactionId} requires gateway status verification. ${risk.summary}`
      );
    }
  }
}

async function start() {
  await connectDB();
  console.log(`Reconciliation worker started; interval=${interval}ms`);
  await runOnce();
  setInterval(() => runOnce().catch(err => console.error("Worker error:", err)), interval);
}

start().catch(err => {
  console.error(err);
  process.exit(1);
});
