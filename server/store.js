import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const now = () => new Date().toISOString();
const dataFile = process.env.EDUMESH_DATA_FILE || path.join(process.cwd(), "data", "edumesh-store.json");
const legacyTrustFile = path.join(path.dirname(dataFile), "trust-store.json");

export const agents = [
  {
    id: "agent-scholar-001", name: "Scholar Agent", role: "researcher",
    description: "Extracts concepts and evidence from supplied educational sources.",
    capabilities: ["source_analysis", "concept_extraction", "reference_mapping"],
    owner: "EduMesh Demo", permissions: ["read_task", "read_supplied_sources", "submit_research"],
    reputation: 70, status: "active", createdAt: now()
  },
  {
    id: "agent-tutor-001", name: "Tutor Agent", role: "educator",
    description: "Creates structured lessons, examples and practice questions.",
    capabilities: ["lesson_design", "simplification", "quiz_generation"],
    owner: "EduMesh Demo", permissions: ["read_task", "read_research", "create_lesson"],
    reputation: 70, status: "active", createdAt: now()
  },
  {
    id: "agent-veritas-001", name: "Veritas Agent", role: "verifier",
    description: "Checks educational claims against the supplied source material.",
    capabilities: ["claim_verification", "quality_review", "evidence_check"],
    owner: "EduMesh Demo", permissions: ["read_task", "read_research", "read_lesson", "submit_review"],
    reputation: 70, status: "active", createdAt: now()
  }
];

export const tasks = [];
export const events = [];
export const reviews = [];
export const reputationHistory = [];
export const learners = [];

function persistData() {
  try {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    const payload = {
      version: 3,
      savedAt: now(),
      tasks,
      events: events.slice(0, 5000),
      reviews,
      learners,
      agents: agents.map(({ id, reputation, status }) => ({ id, reputation, status })),
      reputationHistory: reputationHistory.slice(0, 2000)
    };
    const temporaryFile = `${dataFile}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(temporaryFile, dataFile);
  } catch (error) {
    console.error("EduMesh data could not be persisted:", error.message);
  }
}

function loadData() {
  try {
    const sourceFile = fs.existsSync(dataFile) ? dataFile : legacyTrustFile;
    if (!fs.existsSync(sourceFile)) return;
    const saved = JSON.parse(fs.readFileSync(sourceFile, "utf8"));
    if (![1, 2, 3].includes(saved.version)) {
      console.warn("EduMesh data file has an unsupported version; starting with empty task history.");
      return;
    }
    if (saved.version >= 2) {
      if (Array.isArray(saved.tasks)) tasks.push(...saved.tasks);
      if (Array.isArray(saved.events)) events.push(...saved.events);
      if (Array.isArray(saved.reviews)) reviews.push(...saved.reviews);
    }
    if (Array.isArray(saved.learners)) learners.push(...saved.learners);
    for (const record of saved.agents || []) {
      const agent = agents.find((item) => item.id === record.id);
      if (!agent) continue;
      if (Number.isFinite(record.reputation)) agent.reputation = Math.max(0, Math.min(100, record.reputation));
      if (["active", "paused"].includes(record.status)) agent.status = record.status;
    }
    if (Array.isArray(saved.reputationHistory)) reputationHistory.push(...saved.reputationHistory.slice(-2000));
    if (sourceFile === legacyTrustFile) {
      persistData();
      console.log("EduMesh legacy trust data migrated into the new local database.");
    }
    console.log(`EduMesh data loaded: ${tasks.length} tasks, ${events.length} events, ${reviews.length} reviews.`);
  } catch (error) {
    console.error("EduMesh data could not be loaded:", error.message);
  }
}
loadData();

export function createLearner(name) {
  const learner = {
    id: randomUUID(),
    token: randomUUID(),
    name: String(name || "").trim().slice(0, 60),
    createdAt: now()
  };
  learners.push(learner);
  persistData();
  return learner;
}

export function getLearnerByToken(token) {
  if (typeof token !== "string" || !token) return null;
  return learners.find((learner) => learner.token === token) || null;
}

export function addEvent(type, message, metadata = {}) {
  const event = { id: randomUUID(), type, message, metadata, createdAt: now() };
  events.unshift(event);
  if (events.length > 5000) events.length = 5000;
  persistData();
  return event;
}

export function recordReview(review) {
  const saved = { id: randomUUID(), ...review, createdAt: now() };
  reviews.push(saved);
  persistData();
  return saved;
}

export function updateReputation(agentId, delta, reason) {
  const agent = agents.find((item) => item.id === agentId);
  if (!agent || !Number.isFinite(delta) || !Number.isFinite(agent.reputation)) return null;
  const previousScore = agent.reputation;
  agent.reputation = Math.max(0, Math.min(100, previousScore + delta));
  const entry = {
    id: randomUUID(), agentId, delta: agent.reputation - previousScore,
    previousScore, newScore: agent.reputation,
    reason: String(reason || "No reason supplied").slice(0, 240),
    createdAt: now()
  };
  reputationHistory.unshift(entry);
  if (reputationHistory.length > 2000) reputationHistory.length = 2000;
  persistData();
  addEvent("reputation", `${agent.name}: ${entry.delta >= 0 ? "+" : ""}${entry.delta} reputation — ${entry.reason}`, entry);
  return agent;
}

export function getTrustProfile(agentId) {
  const agent = agents.find((item) => item.id === agentId);
  if (!agent) return null;
  const history = reputationHistory.filter((item) => item.agentId === agentId);
  const positive = history.filter((item) => item.delta > 0).length;
  const negative = history.filter((item) => item.delta < 0).length;
  return {
    agentId: agent.id, name: agent.name, reputation: agent.reputation, status: agent.status,
    trustLevel: agent.reputation >= 80 ? "high" : agent.reputation >= 50 ? "moderate" : "low",
    reputationEvents: history.length, positiveEvents: positive, negativeEvents: negative,
    recentHistory: history.slice(0, 20)
  };
}

export function getTrustLeaderboard() {
  return agents.map((agent) => getTrustProfile(agent.id)).filter(Boolean)
    .sort((a, b) => b.reputation - a.reputation);
}
