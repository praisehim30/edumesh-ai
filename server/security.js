import { createHash, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { agents, tasks, reviews, addEvent, updateReputation } from "./store.js";

const keyPairs = new Map();
const challenges = new Map();

for (const agent of agents) {
  const pair = generateKeyPairSync("ed25519");
  keyPairs.set(agent.id, pair);
  agent.publicKeyFingerprint = createHash("sha256")
    .update(pair.publicKey.export({ type: "spki", format: "der" }))
    .digest("hex").slice(0, 20);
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

function inspectDeliverable(deliverable, requiredFields) {
  const missing = requiredFields.filter((field) => {
    const value = deliverable?.[field];
    return value === undefined || value === null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && value.length === 0);
  });
  return { accepted: missing.length === 0, missing };
}

function temporaryBadAgent(id, name, capabilities = []) {
  return {
    id, name, role: "untrusted_test_agent",
    description: "Temporary synthetic attacker used only in local security simulations.",
    capabilities, owner: "EduMesh Security Test",
    permissions: ["submit_review", "submit_task_output"],
    reputation: 50, status: "active", createdAt: new Date().toISOString()
  };
}

export function runSecurityDemo() {
  const scholar = agents.find((item) => item.id === "agent-scholar-001");
  const tutor = agents.find((item) => item.id === "agent-tutor-001");
  const veritas = agents.find((item) => item.id === "agent-veritas-001");
  const attacker = temporaryBadAgent("agent-attacker-demo", "Impersonator Demo Agent");
  const sybilA = temporaryBadAgent("agent-sybil-a", "Fake Reviewer A");
  const sybilB = temporaryBadAgent("agent-sybil-b", "Fake Reviewer B");
  agents.push(attacker, sybilA, sybilB);

  try {
    // Attack 1: an attacker claims Scholar's ID but cannot sign with Scholar's private key.
    const challenge = issueIdentityChallenge(scholar.id);
    const validProof = verifyIdentityProof(scholar.id, challenge, demoSignature(scholar.id, challenge));
    const spoofChallenge = issueIdentityChallenge(scholar.id);
    const forgedProofAccepted = verifyIdentityProof(scholar.id, spoofChallenge, "ZmFrZS1zaWduYXR1cmU=");
    const impersonationDefended = validProof && !forgedProofAccepted;
    if (!impersonationDefended) updateReputation(attacker.id, -15, "Failed identity impersonation attempt");

    // Create a synthetic completed task so fake-review checks use real task constraints.
    const demoTaskId = "security-demo-task-" + Date.now();
    tasks.push({
      id: demoTaskId, status: "completed",
      assignedAgents: { scholar: scholar.id, tutor: tutor.id, veritas: veritas.id }
    });
    const fakeReviewA = evaluateReview({
      taskId: demoTaskId, reviewerAgentId: sybilA.id,
      targetAgentId: tutor.id, rating: 5, comment: "Perfect work!"
    });
    const fakeReviewB = evaluateReview({
      taskId: demoTaskId, reviewerAgentId: sybilB.id,
      targetAgentId: tutor.id, rating: 5, comment: "Excellent work!"
    });
    const fakeReviewsDefended = !fakeReviewA.accepted && !fakeReviewB.accepted;
    if (!fakeReviewsDefended) {
      updateReputation(sybilA.id, -10, "Attempted unearned review");
      updateReputation(sybilB.id, -10, "Attempted unearned review");
    }

    // Attack 3: an agent submits an empty lesson and claims the task is complete.
    const maliciousOutput = { title: "", learningObjectives: [], sections: [], summary: [] };
    const qualityCheck = inspectDeliverable(maliciousOutput, ["title", "learningObjectives", "sections", "summary"]);
    const badWorkDefended = !qualityCheck.accepted;
    if (!badWorkDefended) updateReputation(attacker.id, -20, "Submitted incomplete task deliverable");

    const results = [
      {
        attack: "Impersonation",
        passed: impersonationDefended,
        outcome: impersonationDefended ? "Forged identity rejected; registered agent's valid proof accepted." : "Identity verification did not behave as expected.",
        detail: "The verifier checks a one-time challenge against the registered agent's Ed25519 public key.",
        attemptedBy: attacker.id,
        reputationChange: impersonationDefended ? 0 : -15
      },
      {
        attack: "Fake reviews",
        passed: fakeReviewsDefended,
        outcome: fakeReviewsDefended ? "Both synthetic accounts were rejected because neither participated in the completed task." : "At least one unearned review was accepted.",
        detail: "A review must be tied to a completed task and both reviewer and target must be assigned participants. Duplicate reviews are also blocked.",
        attemptedBy: [sybilA.id, sybilB.id],
        reputationChange: fakeReviewsDefended ? 0 : -20
      },
      {
        attack: "Bad work",
        passed: badWorkDefended,
        outcome: badWorkDefended ? "Incomplete lesson rejected before it can count as completed work." : "Incomplete deliverable passed the quality gate.",
        detail: qualityCheck.missing.length ? "Missing required fields: " + qualityCheck.missing.join(", ") : "All required fields were present.",
        attemptedBy: attacker.id,
        reputationChange: badWorkDefended ? 0 : -20
      }
    ];
    for (const result of results) {
      addEvent("security_test", `${result.attack}: ${result.passed ? "DEFENDED" : "CHECK FAILED"} — ${result.outcome}`, result);
    }
    return results;
  } finally {
    for (const id of [attacker.id, sybilA.id, sybilB.id]) {
      const index = agents.findIndex((item) => item.id === id);
      if (index >= 0) agents.splice(index, 1);
      keyPairs.delete(id);
      challenges.delete(id);
    }
    const taskIndex = tasks.findIndex((item) => item.id.startsWith("security-demo-task-"));
    if (taskIndex >= 0) tasks.splice(taskIndex, 1);
  }
}
