function analyzePaymentRisk(payment) {
  const reasons = [];
  let score = 0;

  if (payment.lateSuccessDetected) {
    score += 70;
    reasons.push("Gateway SUCCESS arrived after the transaction timed out.");
  }
  if (payment.bankEnquiryStatus === "FAILED") {
    score += 20;
    reasons.push("Bank enquiry was previously answered FAILED.");
  }
  if (payment.bankRefundStatus === "AUTO_REFUND_EXPECTED") {
    score += 10;
    reasons.push("Bank automatic refund may have been triggered; completion is not yet confirmed.");
  }
  if (payment.bankRefundStatus === "REFUNDED") {
    score = 100;
    reasons.push("Bank refund has been confirmed while gateway status is SUCCESS.");
  }

  const riskLevel = score >= 100 ? "CRITICAL" : score >= 70 ? "HIGH" : score >= 30 ? "MEDIUM" : "LOW";
  return {
    score: Math.min(score, 100),
    riskLevel,
    reasons,
    summary: reasons.length
      ? reasons.join(" ")
      : "No late-success/refund mismatch indicators detected."
  };
}

module.exports = { analyzePaymentRisk };
