const nodemailer = require("nodemailer");

async function sendAlert(subject, text) {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, ALERT_FROM, ALERT_TO } = process.env;

  if (!SMTP_HOST || !ALERT_TO) {
    console.warn("[ALERT - SMTP not configured]", subject, text);
    return { sent: false, reason: "SMTP_NOT_CONFIGURED" };
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_SECURE).toLowerCase() === "true",
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined
  });

  await transporter.sendMail({
    from: ALERT_FROM || SMTP_USER,
    to: ALERT_TO,
    subject,
    text
  });

  return { sent: true };
}

module.exports = { sendAlert };
