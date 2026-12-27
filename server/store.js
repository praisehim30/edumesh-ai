import { randomUUID } from "node:crypto";

const now = () => new Date().toISOString();

export const agents = [
  {
    id: "agent-scholar-001",
    name: "Scholar Agent",
    role: "researcher",
    description: "Extracts concepts and evidence from supplied educational sources.",
    capabilities: ["source_analysis", "concept_extraction", "reference_mapping"],
    owner: "EduMesh Demo",
    permissions: ["read_task", "read_supplied_sources", "submit_research"],
    reputation: 70,
    status: "active",
    createdAt: now()
  },
  {
    id: "agent-tutor-001",
    name: "Tutor Agent",
    role: "educator",
    description: "Creates structured lessons, examples and practice questions.",
    capabilities: ["lesson_design", "simplification", "quiz_generation"],
    owner: "EduMesh Demo",
    permissions: ["read_task", "read_research", "create_lesson"],
    reputation: 70,
    status: "active",
    createdAt: now()
  },
  {
    id: "agent-veritas-001",
    name: "Veritas Agent",
    role: "verifier",
    description: "Checks educational claims against the supplied source material.",
    capabilities: ["claim_verification", "quality_review", "evidence_check"],
    owner: "EduMesh Demo",
    permissions: ["read_task", "read_research", "read_lesson", "submit_review"],
    reputation: 70,
    status: "active",
    createdAt: now()
  }
];

export const tasks = [];
export const events = [];
export const reviews = [];

export function addEvent(type, message, metadata = {}) {
  const event = { id: randomUUID(), type, message, metadata, createdAt: now() };
  events.unshift(event);
  return event;
}

export function recordReview(review) {
  const saved = { id: randomUUID(), ...review, createdAt: now() };
  reviews.push(saved);
  return saved;
}

export function updateReputation(agentId, delta, reason) {
  const agent = agents.find((item) => item.id === agentId);
  if (!agent) return null;
  agent.reputation = Math.max(0, Math.min(100, agent.reputation + delta));
  addEvent("reputation", `${agent.name}: ${delta >= 0 ? "+" : ""}${delta} reputation — ${reason}`, {
    agentId, delta, reason, newScore: agent.reputation
  });
  return agent;
}
