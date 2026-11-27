const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const BankRefundConfirmation = require("../models/BankRefundConfirmation");
const Payment = require("../models/Payment");

function extractField(text, regex) {
  const match = text.match(regex);
  return match ? match[1].trim() : null;
}

function parseRefundEmail(parsed) {
  const body = `${parsed.subject || ""}\n${parsed.text || ""}`;
  const transactionId = extractField(body, /(?:transaction\s*(?:id|reference)?|txn\s*(?:id)?)[\s:#=-]*([A-Za-z0-9_-]{4,})/i);
  const amountText = extractField(body, /(?:refund\s*)?amount\s*[:=-]?\s*(?:INR|Rs\.?|₹)?\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  const bankRefundReference = extractField(body, /(?:refund\s*(?:reference|ref|id)|reference\s*(?:number|no|id))\s*[:#=-]*\s*([A-Za-z0-9_-]{4,})/i);
  const amount = amountText ? Number(amountText) : null;
  return { transactionId, amount, bankRefundReference, body };
}

function senderAllowed(fromAddress) {
  const allowed = (process.env.BANK_ALLOWED_SENDERS || "")
    .split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return false;
  return allowed.includes(String(fromAddress || "").toLowerCase());
}

async function processBankMessage(message) {
  const parsed = await simpleParser(message.source);
  const fromAddress = parsed.from && parsed.from.value && parsed.from.value[0]
    ? parsed.from.value[0].address : "";
  if (!senderAllowed(fromAddress)) {
    console.warn(`[BANK INBOX] Ignored email from non-allowlisted sender: ${fromAddress || "unknown"}`);
    return { processed: false, reason: "SENDER_NOT_ALLOWLISTED" };
  }

  const fields = parseRefundEmail(parsed);
  if (!fields.transactionId || !fields.amount || !fields.bankRefundReference) {
    console.warn(`[BANK INBOX] Email ${parsed.messageId || message.uid} needs manual parsing/review; required fields were not found.`);
    return { processed: false, reason: "REQUIRED_FIELDS_NOT_FOUND" };
  }

  const payment = await Payment.findOne({ transactionId: fields.transactionId });
  if (!payment || Number(payment.amount) !== Number(fields.amount)) {
    console.warn(`[BANK INBOX] Email ${parsed.messageId || message.uid} did not match a payment and amount; manual review required.`);
    return { processed: false, reason: "PAYMENT_OR_AMOUNT_MISMATCH" };
  }

  const emailMessageId = parsed.messageId || `imap-uid-${message.uid}`;
  try {
    await BankRefundConfirmation.create({
      transactionId: fields.transactionId,
      amount: fields.amount,
      bankRefundReference: fields.bankRefundReference,
      emailMessageId,
      confirmedAt: parsed.date || new Date(),
      source: "BANK_IMAP_EMAIL",
      verificationStatus: "PENDING_REVIEW"
    });
  } catch (err) {
    if (err.code === 11000) return { processed: true, duplicate: true };
    throw err;
  }

  console.log(`[BANK INBOX] Refund email stored for manual verification: ${fields.transactionId}`);
  return { processed: true, transactionId: fields.transactionId };
}

async function pollBankInbox() {
  const required = ["BANK_IMAP_HOST", "BANK_IMAP_USER", "BANK_IMAP_PASS"];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length) throw new Error(`Incoming bank email is not configured: ${missing.join(", ")}`);

  const client = new ImapFlow({
    host: process.env.BANK_IMAP_HOST,
    port: Number(process.env.BANK_IMAP_PORT || 993),
    secure: String(process.env.BANK_IMAP_SECURE).toLowerCase() !== "false",
    auth: { user: process.env.BANK_IMAP_USER, pass: process.env.BANK_IMAP_PASS },
    logger: false
  });

  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const unseenUids = await client.search({ seen: false }, { uid: true });
      for await (const message of client.fetch(unseenUids, { uid: true, source: true }, { uid: true })) {
        const result = await processBankMessage(message);
        // Mark as seen only after processing or explicit manual-review routing.
        if (result.processed || ["SENDER_NOT_ALLOWLISTED", "REQUIRED_FIELDS_NOT_FOUND", "PAYMENT_OR_AMOUNT_MISMATCH"].includes(result.reason)) {
          await client.messageFlagsAdd(message.uid, ["\\Seen"], { uid: true });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}

module.exports = { pollBankInbox, processBankMessage, parseRefundEmail };
