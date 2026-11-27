const service = require("../services/payment.service");

const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

exports.create = asyncHandler(async (req, res) => {
  const { transactionId, amount } = req.body;
  if (!transactionId || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    return res.status(400).json({ success: false, message: "transactionId and a positive amount are required" });
  }
  const payment = await service.createPayment(req.body);
  res.status(201).json({ success: true, data: payment });
});

exports.get = asyncHandler(async (req, res) => {
  const payment = await require("../models/Payment").findOne({ transactionId: req.params.transactionId });
  if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
  res.json({ success: true, data: payment });
});

exports.timeout = asyncHandler(async (req, res) => {
  const payment = await service.markTimeout(req.params.transactionId, req.body.reason);
  if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
  res.json({ success: true, data: payment });
});

exports.bankEnquiry = asyncHandler(async (req, res) => {
  const payment = await service.recordBankEnquiry(
    req.params.transactionId, req.body.responseStatus, req.body.responseCode
  );
  res.json({ success: true, data: payment });
});

exports.gatewayCallback = asyncHandler(async (req, res) => {
  // TODO: verify real gateway signature before accepting callback.
  const result = await service.handleGatewayCallback(req.body);
  res.json({ success: true, data: result });
});

exports.refundConfirmation = asyncHandler(async (req, res) => {
  const confirmation = await service.confirmBankRefund(req.body);
  res.status(201).json({ success: true, message: "Refund confirmation stored for verification", data: confirmation });
});

exports.verifyRefund = asyncHandler(async (req, res) => {
  // TODO: protect this route with admin authentication + authorization.
  const result = await service.verifyBankRefund(req.params.id);
  res.json({ success: true, data: result });
});
