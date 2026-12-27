import { agents, tasks, addEvent, updateReputation } from "./store.js";

const requiredCapabilities = {
  scholar: ["source_analysis", "concept_extraction"],
  tutor: ["lesson_design", "quiz_generation"],
  veritas: ["claim_verification", "evidence_check"]
};

function discoverAgent(capabilities) {
  return agents
    .filter((agent) => agent.status === "active")
    .map((agent) => ({ agent, matched: capabilities.filter((capability) => agent.capabilities.includes(capability)) }))
    .filter((item) => item.matched.length === capabilities.length)
    .sort((a, b) => b.agent.reputation - a.agent.reputation)[0]?.agent;
}

async function askModel(role, instructions, input) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("AI is not configured. Add GROQ_API_KEY to your .env file and restart the server.");
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 1400,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${instructions}\nReturn only a valid JSON object. Do not invent sources or claim you verified facts externally.` },
        { role: "user", content: JSON.stringify(input) }
      ]
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error?.message || `Groq request failed (${response.status}).`;
    throw new Error(message);
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${role} returned an empty response.`);
  try { return JSON.parse(content); }
  catch { throw new Error(`${role} returned invalid JSON. Please retry.`); }
}

export async function runEducationTask({ topic, sourceText }) {
  const selected = {
    scholar: discoverAgent(requiredCapabilities.scholar),
    tutor: discoverAgent(requiredCapabilities.tutor),
    veritas: discoverAgent(requiredCapabilities.veritas)
  };
  const missing = Object.entries(selected).filter(([, agent]) => !agent).map(([role]) => role);
  if (missing.length) throw new Error(`No active agent available for: ${missing.join(", ")}`);

  const task = {
    id: `task-${Date.now()}`, topic, status: "in_progress", mode: "groq-ai",
    model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
    assignedAgents: Object.fromEntries(Object.entries(selected).map(([role, agent]) => [role, agent.id])),
    createdAt: new Date().toISOString(), stages: []
  };
  tasks.unshift(task);
  addEvent("task", `AI task created: ${topic}`, { taskId: task.id, mode: task.mode });

  try {
    const research = await askModel("Scholar", "You are Scholar, an educational research agent. Extract the important ideas only from the supplied source. Distinguish source-supported information from gaps. Return JSON with summary (array of concise points), keyTerms (array), and limitations (array).", { topic, sourceText });
    if (!Array.isArray(research.summary) || !Array.isArray(research.keyTerms)) throw new Error("Scholar response is missing required fields.");
    task.stages.push({ name: "research", agentId: selected.scholar.id, status: "completed", output: research });
    addEvent("agent_work", "Scholar completed AI source analysis.", { taskId: task.id, agentId: selected.scholar.id });

    const lesson = await askModel("Tutor", "You are Tutor, an instructional designer. Use only the supplied research notes and source. Create a useful beginner-friendly mini lesson. Return JSON with title, learningObjectives (array), keyPoints (array), explanation (string), practiceQuestions (array of objects with question and answer), and evidenceNote (string). Do not add unsupported factual claims.", { topic, sourceText, research });
    if (!Array.isArray(lesson.learningObjectives) || !Array.isArray(lesson.practiceQuestions)) throw new Error("Tutor response is missing required fields.");
    lesson.agentId = selected.tutor.id;
    task.stages.push({ name: "lesson_design", agentId: selected.tutor.id, status: "completed", output: lesson });
    addEvent("agent_work", "Tutor created an AI-generated lesson.", { taskId: task.id, agentId: selected.tutor.id });

    const verification = await askModel("Veritas", "You are Veritas, a skeptical educational quality reviewer. Compare every key point and lesson claim with the source text. Flag claims that are absent, overstated, contradictory or unclear. Be strict. Return JSON with status ('passed' or 'needs_review'), checkedEvidenceCount (number), unsupportedClaims (array), issues (array), and recommendation (string). Passing means traceable to the supplied text, not independently proven true.", { topic, sourceText, research, lesson });
    if (!["passed", "needs_review"].includes(verification.status) || !Array.isArray(verification.unsupportedClaims)) {
      throw new Error("Veritas response is missing required verification fields.");
    }
    verification.agentId = selected.veritas.id;
    verification.limitations = ["AI review checks consistency with the supplied source; it does not independently establish that the source is accurate."];
    task.stages.push({ name: "verification", agentId: selected.veritas.id, status: verification.status, output: verification });
    addEvent("agent_work", `Veritas completed AI review: ${verification.status}.`, { taskId: task.id, agentId: selected.veritas.id, issues: verification.issues || [] });

    task.status = verification.status === "passed" ? "completed" : "needs_review";
    task.result = { lesson, verification, research };
    if (task.status === "completed") {
      updateReputation(selected.scholar.id, 2, "Completed source analysis accepted by Veritas");
      updateReputation(selected.tutor.id, 2, "Created lesson accepted by Veritas");
      updateReputation(selected.veritas.id, 2, "Completed evidence review");
    } else {
      updateReputation(selected.veritas.id, 1, "Flagged lesson for human review");
    }
    addEvent("task", `AI task ${task.status}: ${topic}`, { taskId: task.id });
    return task;
  } catch (error) {
    task.status = "failed";
    task.error = error.message;
    addEvent("task_error", `AI task failed: ${error.message}`, { taskId: task.id });
    throw error;
  }
}
