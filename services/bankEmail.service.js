const nodemailer = require("nodemailer");
const BankEmailLog = require("../models/BankEmailLog");

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("Outgoing SMTP is not configured (SMTP_HOST/SMTP_USER/SMTP_PASS)");
  }
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_SECURE).toLowerCase() === "true",
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
}

function buildBankEmail(payment) {
  const subject = `Urgent: Late Payment Success - ${payment.transactionId} - Refund Verification Required`;
  const text = [
    "Dear Bank Payment Operations Team,", "",
    "Our payment gateway has confirmed SUCCESS for the transaction below after our initial processing timeout.",
    "Our bank enquiry response was previously FAILED. Please verify whether an automatic refund has been initiated or completed.", "",
    "Transaction details:",
    `Transaction ID: ${payment.transactionId}`,
    `Bank reference: ${payment.bankReference || "Not available in our records"}`,
    `Amount: ${payment.currency || "INR"} ${payment.amount}`,
    `Gateway transaction reference: ${payment.gatewayTransactionId || "Not available"}`,
    `Initial status: ${payment.initialPaymentStatus}`,
    `Bank enquiry status: ${payment.bankEnquiryStatus}`,
    `Gateway final status: ${payment.gatewayStatus}`,
    `Gateway success time: ${payment.gatewaySucceededAt ? payment.gatewaySucceededAt.toISOString() : "Not available"}`,
    "",
    "Requested action:",
    "1. Please verify this transaction against your records.",
    "2. If the automatic refund has not yet been processed, please advise whether it can be held/stopped under your procedure.",
    "3. If the refund has already been processed, please confirm the refund date, amount and bank refund reference.",
    "",
    "This email is a request for verification and coordination. It is not a request to create a second debit or duplicate charge.",
    "Please reply with the outcome so that we can update our reconciliation records.", "",
    "Regards,", "Payment Operations Team"
  ].join("\n");
  return { subject, text };
}

async function sendLateSuccessEmailToBank(payment) {
  const enabled = String(process.env.BANK_REFUND_EMAIL_ENABLED).toLowerCase() === "true";
  const to = (process.env.BANK_REFUND_EMAIL_TO || "").trim();
  if (!enabled || !to) {
    console.warn(`[BANK EMAIL NOT SENT] ${payment.transactionId}: set BANK_REFUND_EMAIL_ENABLED=true and BANK_REFUND_EMAIL_TO after the bank provides the official address.`);
    return { sent: false, skipped: true, reason: "BANK_EMAIL_NOT_CONFIGURED" };
  }

  const idempotencyKey = `late-success-bank-email:${payment.transactionId}`;
  let log = await BankEmailLog.findOne({ idempotencyKey });
  if (log && log.status === "SENT") {
    return { sent: true, duplicate: true, messageId: log.messageId };
  }

  const { subject, text } = buildBankEmail(payment);
  if (!log) {
    try {
      log = await BankEmailLog.create({
        idempotencyKey,
        transactionId: payment.transactionId,
        recipient: to,
        subject,
        status: "SENDING"
      });
    } catch (err) {
      if (err.code === 11000) {
        log = await BankEmailLog.findOne({ idempotencyKey });
        if (log && log.status === "SENT") return { sent: true, duplicate: true, messageId: log.messageId };
      } else throw err;
    }
  } else {
    log.status = "SENDING";
    log.error = undefined;
    log.recipient = to;
    await log.save();
  }

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: process.env.ALERT_FROM || process.env.SMTP_USER,
      to,
      cc: process.env.BANK_REFUND_EMAIL_CC || undefined,
      subject,
      text,
      headers: { "X-Transaction-ID": payment.transactionId },
      messageId: `<late-success-${Buffer.from(payment.transactionId).toString("hex")}@payment-monitor>`
    });
    log.status = "SENT";
    log.messageId = info.messageId;
    log.sentAt = new Date();
    await log.save();
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    log.status = "FAILED";
    log.error = err.message;
    await log.save();
    throw err;
  }
}

module.exports = { sendLateSuccessEmailToBank };
