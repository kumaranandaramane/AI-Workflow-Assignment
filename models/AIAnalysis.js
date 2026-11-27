const mongoose = require("mongoose");

const AIAnalysisSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    amount: Number,
    currency: String,
    provider: {
      type: String,
      default: "GROQ"
    },
    model: String,
    riskSnapshot: {
      riskLevel: String,
      score: Number,
      reasons: [String]
    },
    analysis: {
      riskCategory: String,
      riskExplanation: String,
      investigationSummary: String,
      recommendedActions: [String],
      requiresManualReview: Boolean
    },
    status: {
      type: String,
      enum: ["COMPLETED", "FAILED"],
      default: "COMPLETED",
      index: true
    },
    errorMessage: String,
    analyzedAt: Date
  },
  { timestamps: true }
);

module.exports = mongoose.model("AIAnalysis", AIAnalysisSchema);
