require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
const connectDB = require("../config/db");
const { pollBankInbox } = require("../services/bankInbox.service");

const interval = Number(process.env.BANK_IMAP_POLL_INTERVAL_MS || 60000);
let running = false;

async function pollSafely() {
  if (running) return;
  running = true;
  try {
    await pollBankInbox();
  } catch (err) {
    console.error("Bank inbox polling failed:", err.message);
  } finally {
    running = false;
  }
}

async function start() {
  await connectDB();
  console.log(`Bank refund email listener started; polling every ${interval}ms`);
  await pollSafely();
  setInterval(pollSafely, interval);
}

start().catch(err => {
  console.error("Bank email listener startup failed:", err);
  process.exit(1);
});
