import { createHash, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { agents, tasks, reviews, addEvent } from "./store.js";

const keyPairs = new Map();
const challenges = new Map();

for (const agent of agents) {
  const pair = generateKeyPairSync("ed25519");
  keyPairs.set(agent.id, pair);
  agent.publicKeyFingerprint = createHash("sha256").update(pair.publicKey.export({ type: "spki", format: "der" })).digest("hex").slice(0, 20);
}

export function issueIdentityChallenge(agentId) {
  if (!keyPairs.has(agentId)) return null;
  const challenge = randomBytes(24).toString("hex");
  challenges.set(agentId, { challenge, expiresAt: Date.now() + 60_000 });
  return challenge;
}

export function verifyIdentityProof(agentId, challenge, signature) {
  const saved = challenges.get(agentId);
  challenges.delete(agentId);
  if (!saved || saved.challenge !== challenge || saved.expiresAt < Date.now()) return false;
  const pair = keyPairs.get(agentId);
  if (!pair || typeof signature !== "string") return false;
  try {
    return verify(null, Buffer.from(challenge), pair.publicKey, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

function demoSignature(agentId, challenge) {
  return sign(null, Buffer.from(challenge), keyPairs.get(agentId).privateKey).toString("base64");
}

export function evaluateReview({ taskId, reviewerAgentId, targetAgentId, rating, comment }) {
  const task = tasks.find((item) => item.id === taskId && item.status === "completed");
  if (!task) return { accepted: false, reason: "Reviews require a completed, verifiable task." };
  if (!task.assignedAgents || !Object.values(task.assignedAgents).includes(reviewerAgentId)) {
    return { accepted: false, reason: "Reviewer did not participate in this task." };
  }
  if (reviewerAgentId === targetAgentId) return { accepted: false, reason: "Agents cannot review themselves." };
  if (!task.assignedAgents || !Object.values(task.assignedAgents).includes(targetAgentId)) {
    return { accepted: false, reason: "Target agent did not participate in this task." };
  }
  if (reviews.some((item) => item.taskId === taskId && item.reviewerAgentId === reviewerAgentId && item.targetAgentId === targetAgentId)) {
    return { accepted: false, reason: "Duplicate review for this task." };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof comment !== "string" || comment.length > 500) {
    return { accepted: false, reason: "Review format is invalid." };
  }
  return { accepted: true };
}

export function inspectClaims(sourceText, claims) {
  const source = String(sourceText || "").toLowerCase();
  const unsupportedClaims = claims.filter((claim) => {
    const normalized = String(claim).toLowerCase().trim();
    return !normalized || !source.includes(normalized);
  });
  return {
    passed: source.length > 0 && unsupportedClaims.length === 0,
    checkedCount: claims.length,
    unsupportedClaims,
    note: "This is source-traceability checking, not independent proof that the supplied source is true."
  };
}

export function runSecurityDemo() {
  const agent = agents.find((item) => item.id === "agent-scholar-001");
  const challenge = issueIdentityChallenge(agent.id);
  const legitimateSignature = demoSignature(agent.id, challenge);
  const validIdentity = verifyIdentityProof(agent.id, challenge, legitimateSignature);

  const spoofChallenge = issueIdentityChallenge(agent.id);
  const impersonationRejected = !verifyIdentityProof(agent.id, spoofChallenge, "ZmFrZS1zaWduYXR1cmU=");

  const fakeReview = evaluateReview({
    taskId: "task-that-does-not-exist",
    reviewerAgentId: "agent-tutor-001",
    targetAgentId: agent.id,
    rating: 5,
    comment: "Amazing agent!"
  });

  const badWork = inspectClaims(
    "Supervised learning uses labelled examples to learn a mapping from inputs to outputs.",
    ["The moon is made of cheese."]
  );

  const results = [
    { attack: "Impersonation", passed: validIdentity && impersonationRejected, outcome: impersonationRejected ? "Rejected forged identity proof" : "Unexpected identity result", detail: "A valid Ed25519 proof succeeds; a forged signature fails." },
    { attack: "Fake review", passed: !fakeReview.accepted, outcome: fakeReview.reason, detail: "Reviews must reference a completed task and participating agents." },
    { attack: "Bad work", passed: !badWork.passed, outcome: "Unsupported claim flagged", detail: badWork.unsupportedClaims.join("; ") }
  ];
  for (const result of results) addEvent("security_test", `${result.attack}: ${result.passed ? "DEFENDED" : "CHECK FAILED"} — ${result.outcome}`, result);
  return results;
}
