const Payment = require("../models/Payment");

exports.cases = async (req, res, next) => {
  try {
    const filter = { investigationStatus: { $in: ["OPEN", "BANK_CONTACTED", "REFUND_CONFIRMED"] } };
    if (req.query.status) filter.investigationStatus = req.query.status;
    const items = await Payment.find(filter).sort({ riskLevel: -1, updatedAt: -1 }).limit(200);
    res.json({ success: true, count: items.length, data: items });
  } catch (err) { next(err); }
};
