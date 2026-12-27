import { agents, tasks, addEvent, updateReputation } from "./store.js";

const requiredCapabilities = {
  scholar: ["source_analysis", "concept_extraction"],
  tutor: ["lesson_design", "quiz_generation"],
  veritas: ["claim_verification", "evidence_check"]
};

function discoverAgent(capabilities) {
  return agents
    .filter((agent) => agent.status === "active")
    .map((agent) => ({
      agent,
      matched: capabilities.filter((capability) => agent.capabilities.includes(capability))
    }))
    .filter((item) => item.matched.length === capabilities.length)
    .sort((a, b) => b.agent.reputation - a.agent.reputation)[0]?.agent;
}

export async function runEducationTask({ topic, sourceText }) {
  const selected = {
    scholar: discoverAgent(requiredCapabilities.scholar),
    tutor: discoverAgent(requiredCapabilities.tutor),
    veritas: discoverAgent(requiredCapabilities.veritas)
  };

  const missing = Object.entries(selected).filter(([, agent]) => !agent).map(([role]) => role);
  if (missing.length) {
    throw new Error(`No active agent available for: ${missing.join(", ")}`);
  }

  const task = {
    id: `task-${Date.now()}`,
    topic,
    status: "in_progress",
    mode: "deterministic-demo",
    assignedAgents: Object.fromEntries(Object.entries(selected).map(([role, agent]) => [role, agent.id])),
    createdAt: new Date().toISOString(),
    stages: []
  };
  tasks.unshift(task);
  addEvent("task", `Task created: ${topic}`, { taskId: task.id });

  const sourceSentences = sourceText
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 20)
    .slice(0, 8);

  const research = {
    agentId: selected.scholar.id,
    summary: sourceSentences.length
      ? sourceSentences
      : ["No source text was supplied. The lesson will be a clearly labelled general outline requiring source verification."],
    note: "Research is limited to the text supplied by the user in this deterministic demo."
  };
  task.stages.push({ name: "research", agentId: selected.scholar.id, status: "completed", output: research });
  addEvent("agent_work", `${selected.scholar.name} completed source extraction.`, { taskId: task.id, agentId: selected.scholar.id });

  const lesson = {
    agentId: selected.tutor.id,
    title: `Introduction to ${topic}`,
    learningObjectives: [
      `Explain the basic meaning of ${topic}.`,
      `Identify key ideas in the supplied learning material.`,
      `Apply the concepts through a short practice activity.`
    ],
    keyPoints: research.summary,
    practiceQuestions: [
      { question: `In your own words, explain the central idea of ${topic}.`, type: "short_answer" },
      { question: "Choose one key point from the source and explain why it matters.", type: "short_answer" },
      { question: "What is one practical example or application of this concept?", type: "short_answer" }
    ],
    evidenceNote: "Key points are copied from the supplied source excerpts; additional explanation should be checked against a trusted course source."
  };
  task.stages.push({ name: "lesson_design", agentId: selected.tutor.id, status: "completed", output: lesson });
  addEvent("agent_work", `${selected.tutor.name} created the lesson draft.`, { taskId: task.id, agentId: selected.tutor.id });

  const unsupported = lesson.keyPoints.filter((point) => !sourceText.includes(point));
  const verification = {
    agentId: selected.veritas.id,
    status: unsupported.length === 0 && sourceSentences.length > 0 ? "passed" : "needs_review",
    checkedEvidenceCount: lesson.keyPoints.length,
    unsupportedClaims: unsupported,
    limitations: sourceSentences.length
      ? ["This checks traceability to supplied text, not whether the source itself is factually correct."]
      : ["No source text was supplied; independent factual verification is not possible."]
  };
  task.stages.push({ name: "verification", agentId: selected.veritas.id, status: verification.status, output: verification });
  addEvent("agent_work", `${selected.veritas.name} completed the evidence check: ${verification.status}.`, { taskId: task.id, agentId: selected.veritas.id });

  task.status = verification.status === "passed" ? "completed" : "needs_review";
  task.result = { lesson, verification };
  if (task.status === "completed") {
    updateReputation(selected.scholar.id, 2, "Completed a traceable research stage");
    updateReputation(selected.tutor.id, 2, "Completed a lesson stage accepted for verification");
    updateReputation(selected.veritas.id, 2, "Completed an evidence verification stage");
  }
  addEvent("task", `Task ${task.status}: ${topic}`, { taskId: task.id });
  return task;
}
