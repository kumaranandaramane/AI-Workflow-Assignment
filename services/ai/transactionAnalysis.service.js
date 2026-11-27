const AIAnalysis = require("../../models/AIAnalysis");
const { getGroqClient } = require("./groq.service");
const { buildTransactionPrompt } = require("./prompt.service");

const ALLOWED_CATEGORIES = new Set([
  "POSSIBLE_DUPLICATE_REFUND",
  "LATE_GATEWAY_SUCCESS",
  "PAYMENT_STATUS_MISMATCH",
  "INSUFFICIENT_INFORMATION"
]);

function parseAndValidate(content) {
  let parsed;

  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error("Groq returned invalid JSON");
  }

  if (
    !parsed ||
    typeof parsed.riskCategory !== "string" ||
    !ALLOWED_CATEGORIES.has(parsed.riskCategory) ||
    typeof parsed.riskExplanation !== "string" ||
    typeof parsed.investigationSummary !== "string" ||
    !Array.isArray(parsed.recommendedActions) ||
    !parsed.recommendedActions.every(item => typeof item === "string") ||
    typeof parsed.requiresManualReview !== "boolean"
  ) {
    throw new Error("Groq response failed AI analysis schema validation");
  }

  return parsed;
}

async function analyzeTransaction(payment, riskResult) {
  const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
  const transactionId = payment.transactionId;

  try {
    const groq = getGroqClient();

    const response = await groq.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content:
            "You are a payment investigation analysis assistant. " +
            "Return only a JSON object matching the requested fields. " +
            "Never assert an unverified bank refund is complete."
        },
        {
          role: "user",
          content: buildTransactionPrompt(payment, riskResult)
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 1200
    });

    const content = response.choices &&
      response.choices[0] &&
      response.choices[0].message &&
      response.choices[0].message.content;

    if (!content) {
      throw new Error("Groq returned an empty response");
    }

    const analysis = parseAndValidate(content);

    const saved = await AIAnalysis.findOneAndUpdate(
      { transactionId },
      {
        $set: {
          transactionId,
          amount: payment.amount,
          currency: payment.currency,
          provider: "GROQ",
          model,
          riskSnapshot: {
            riskLevel: riskResult.riskLevel,
            score: riskResult.score,
            reasons: riskResult.reasons
          },
          analysis,
          status: "COMPLETED",
          errorMessage: undefined,
          analyzedAt: new Date()
        }
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );

    return saved;
  } catch (error) {
    // Keep a failure record for troubleshooting; never let an LLM outage
    // reverse or fail the already-processed gateway payment status.
    try {
      await AIAnalysis.findOneAndUpdate(
        { transactionId },
        {
          $set: {
            transactionId,
            amount: payment.amount,
            currency: payment.currency,
            provider: "GROQ",
            model,
            riskSnapshot: {
              riskLevel: riskResult.riskLevel,
              score: riskResult.score,
              reasons: riskResult.reasons
            },
            status: "FAILED",
            errorMessage: String(error.message || "Groq analysis failed").slice(0, 1000),
            analyzedAt: new Date()
          }
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      );
    } catch (dbError) {
      console.error("Could not save Groq analysis failure:", dbError.message);
    }

    throw error;
  }
}

module.exports = { analyzeTransaction };
