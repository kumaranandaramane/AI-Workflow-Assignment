const router = require("express").Router();
const payment = require("../controllers/payment.controller");
const monitoring = require("../controllers/monitoring.controller");

router.get("/health", (req, res) => res.json({ success: true, service: "ai-payment-monitor" }));
router.post("/payments", payment.create);
router.get("/payments/:transactionId", payment.get);
router.post("/payments/:transactionId/timeout", payment.timeout);
router.post("/payments/:transactionId/bank-enquiry", payment.bankEnquiry);
router.post("/gateway/callback", payment.gatewayCallback);
router.post("/bank-refunds/confirm", payment.refundConfirmation);
router.post("/bank-refunds/:id/verify", payment.verifyRefund);
router.get("/monitoring/cases", monitoring.cases);

module.exports = router;
