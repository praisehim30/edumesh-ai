import "dotenv/config";
import express from "express";
import cors from "cors";
import { agents, tasks, events, reviews, learners, addEvent, reputationHistory, getTrustProfile, getTrustLeaderboard, updateReputation, createLearner, getLearnerByToken } from "./store.js";
import { runEducationTask, previewTeamSelection } from "./orchestrator.js";
import { issueIdentityChallenge, verifyIdentityProof, evaluateReview, runSecurityDemo } from "./security.js";
import { recordReview } from "./store.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

function authenticatedLearner(req, res) {
  const authorization = req.headers.authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const learner = getLearnerByToken(token);
  if (!learner) {
    res.status(401).json({ error: "A valid learner identity is required. Create or select a learner profile first." });
    return null;
  }
  return learner;
}

app.post("/api/learners", (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name || name.length > 60) {
    return res.status(400).json({ error: "Enter a learner name between 1 and 60 characters." });
  }
  const learner = createLearner(name);
  res.status(201).json({ learner: { id: learner.id, name: learner.name, token: learner.token } });
});

app.get("/api/learners/me", (req, res) => {
  const learner = authenticatedLearner(req, res);
  if (!learner) return;
  res.json({ learner: { id: learner.id, name: learner.name } });
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", name: "EduMesh AI API", mode: process.env.GROQ_API_KEY ? "groq-ai" : "not-configured", model: process.env.GROQ_MODEL || "openai/gpt-oss-20b" });
});

app.get("/api/agents", (_req, res) => {
  res.json({ agents });
});

app.get("/api/agents/team-preview", (_req, res) => {
  const roles = previewTeamSelection();
  const available = roles.every((role) => Boolean(role.selectedAgent));
  res.json({ available, selectionPolicy: "Capability eligibility first; then 80% capability fit and 20% reputation.", roles });
});

app.get("/api/agents/discover", (req, res) => {
  const requested = String(req.query.capabilities || "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  if (!requested.length) return res.status(400).json({ error: "Provide at least one capability." });

  const matches = agents
    .filter((agent) => agent.status === "active")
    .map((agent) => ({
      ...agent,
      matchedCapabilities: requested.filter((capability) => agent.capabilities.includes(capability))
    }))
    .filter((agent) => agent.matchedCapabilities.length > 0)
    .sort((a, b) => b.matchedCapabilities.length - a.matchedCapabilities.length || b.reputation - a.reputation);

  res.json({ requestedCapabilities: requested, matches });
});

app.get("/api/events", (_req, res) => res.json({ events }));
app.get("/api/reviews", (_req, res) => res.json({ reviews }));

app.get("/api/trust/leaderboard", (_req, res) => {
  res.json({ leaderboard: getTrustLeaderboard(), historyCount: reputationHistory.length });
});

app.get("/api/agents/:id/trust", (req, res) => {
  const profile = getTrustProfile(req.params.id);
  if (!profile) return res.status(404).json({ error: "Agent not found." });
  res.json({ profile });
});
app.get("/api/tasks", (_req, res) => res.json({ tasks }));
app.get("/api/lessons/published", (_req, res) => {
  const lessons = tasks.filter((task) => task.status === "published" && task.result?.lesson)
    .map((task) => ({ id: task.id, topic: task.topic, lesson: task.result.lesson, publication: task.publication }));
  res.json({ lessons });
});
app.get("/api/lessons/published/:id", (req, res) => {
  const task = tasks.find((item) => item.id === req.params.id && item.status === "published" && item.result?.lesson);
  if (!task) return res.status(404).json({ error: "Published lesson not found." });
  res.json({ id: task.id, topic: task.topic, lesson: task.result.lesson, publication: task.publication });
});

app.get("/api/lessons/published/:id/attempts", (req, res) => {
  const learner = authenticatedLearner(req, res);
  if (!learner) return;
  const task = tasks.find((item) => item.id === req.params.id && item.status === "published" && item.result?.lesson);
  if (!task) return res.status(404).json({ error: "Published lesson not found." });
  const attempts = (task.assessmentAttempts || []).filter((attempt) => attempt.learnerId === learner.id);
  res.json({ attempts });
});

app.post("/api/lessons/published/:id/attempts", (req, res) => {
  const learner = authenticatedLearner(req, res);
  if (!learner) return;
  const task = tasks.find((item) => item.id === req.params.id && item.status === "published" && item.result?.lesson);
  if (!task) return res.status(404).json({ error: "Published lesson not found." });
  const questions = task.result.lesson.quizQuestions;
  if (!Array.isArray(questions) || !questions.length) return res.status(409).json({ error: "This lesson has no quiz yet." });
  const answers = req.body?.answers;
  if (!Array.isArray(answers) || answers.length !== questions.length || Array.from({ length: questions.length }, (_, index) => answers[index]).some((value) => !Number.isInteger(value) || value < 0 || value > 3)) {
    return res.status(400).json({ error: "Submit one valid option for every question." });
  }
  const results = questions.map((question, index) => ({
    question: question.question,
    selectedAnswerIndex: answers[index],
    correctAnswerIndex: question.correctAnswerIndex,
    correct: answers[index] === question.correctAnswerIndex,
    explanation: question.explanation || ""
  }));
  const score = results.filter((item) => item.correct).length;
  const attempt = {
    id: `attempt-${Date.now()}-${learner.id.slice(0, 8)}`,
    learnerId: learner.id, learnerName: learner.name,
    submittedAt: new Date().toISOString(),
    score, total: questions.length, answers: [...answers], results
  };
  task.assessmentAttempts = [...(task.assessmentAttempts || []), attempt];
  addEvent("assessment_submitted", `${learner.name} submitted assessment for ${task.topic}: ${score}/${questions.length}.`, { taskId: task.id, learnerId: learner.id, score, total: questions.length });
  res.status(201).json({ score, total: questions.length, results, submittedAt: attempt.submittedAt });
});

app.post("/api/agents/:id/challenge", (req, res) => {
  const challenge = issueIdentityChallenge(req.params.id);
  if (!challenge) return res.status(404).json({ error: "Agent not found." });
  res.json({ agentId: req.params.id, challenge, expiresInSeconds: 60 });
});

app.post("/api/agents/:id/verify", (req, res) => {
  const { challenge, signature } = req.body || {};
  const valid = verifyIdentityProof(req.params.id, challenge, signature);
  addEvent("identity", `${req.params.id} identity proof ${valid ? "verified" : "rejected"}.`, { agentId: req.params.id, valid });
  res.status(valid ? 200 : 401).json({ verified: valid });
});

app.post("/api/reviews", (req, res) => {
  const review = req.body || {};
  const decision = evaluateReview(review);
  if (!decision.accepted) return res.status(422).json({ accepted: false, reason: decision.reason });
  const saved = recordReview(review);
  addEvent("review", "A task-linked agent review was recorded.", { reviewId: saved.id, taskId: saved.taskId });
  res.status(201).json({ accepted: true, review: saved });
});

app.post("/api/security/demo", (_req, res) => {
  res.json({ results: runSecurityDemo() });
});

app.post("/api/tasks/:id/review", (req, res) => {
  const task = tasks.find((item) => item.id === req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (!task.result?.verification) return res.status(409).json({ error: "Task has no completed verification report." });
  if (!["awaiting_human_review", "revision_requested"].includes(task.status)) {
    return res.status(409).json({ error: `Task cannot be reviewed from status: ${task.status}.` });
  }
  const action = String(req.body?.action || "");
  const note = String(req.body?.note || "").trim().slice(0, 1000);
  if (!["approve", "reject", "request_revision"].includes(action)) {
    return res.status(400).json({ error: "Action must be approve, reject, or request_revision." });
  }
  if (action !== "approve" && !note) {
    return res.status(400).json({ error: "A note is required when rejecting or requesting a revision." });
  }
  const statusByAction = { approve: "approved", reject: "rejected", request_revision: "revision_requested" };
  const review = {
    id: `review-${Date.now()}`,
    action,
    status: statusByAction[action],
    note,
    reviewer: "human-operator",
    reviewedAt: new Date().toISOString(),
    verificationStatusAtReview: task.result.verification.status
  };
  task.reviewHistory = [...(task.reviewHistory || []), review];
  task.review = review;
  task.status = review.status;
  if (action === "approve") {
    for (const [role, agentId] of Object.entries(task.assignedAgents || {})) {
      updateReputation(agentId, 1, `Human-approved contribution to task ${task.id} (${role})`);
    }
  } else if (action === "reject") {
    for (const agentId of Object.values(task.assignedAgents || {})) {
      updateReputation(agentId, -2, `Human rejected task ${task.id}: ${note}`);
    }
  }
  addEvent("human_review", `Human reviewer ${action.replace("_", " ")} task ${task.id}.`, {
    taskId: task.id, reviewId: review.id, action, verificationStatus: review.verificationStatusAtReview, note
  });
  res.json({ task, review });
});

app.post("/api/tasks/:id/publish", (req, res) => {
  const task = tasks.find((item) => item.id === req.params.id);
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (task.status === "published" && task.publication) return res.json({ task, alreadyPublished: true });
  if (task.status !== "approved" || task.review?.action !== "approve") {
    return res.status(409).json({ error: "Only a task with a recorded human approval can be published." });
  }
  task.status = "published";
  task.publication = {
    publishedAt: new Date().toISOString(),
    publishedBy: "human-operator",
    visibility: "public"
  };
  addEvent("lesson_published", `Lesson published: ${task.result.lesson.title || task.topic}`, {
    taskId: task.id, publishedAt: task.publication.publishedAt, publishedBy: task.publication.publishedBy
  });
  res.json({ task });
});

app.post("/api/tasks/:id/revise", async (req, res) => {
  const original = tasks.find((item) => item.id === req.params.id);
  if (!original) return res.status(404).json({ error: "Task not found." });
  if (original.status !== "revision_requested" || !original.review?.note) {
    return res.status(409).json({ error: "A recorded revision request is required before rerunning the agents." });
  }
  if (!original.sourceText) {
    return res.status(409).json({ error: "This task predates source retention. Create a new task with the original source material, then request revisions on that task." });
  }
  try {
    const revised = await runEducationTask({
      topic: original.topic,
      sourceText: original.sourceText,
      revisionFeedback: original.review.note,
      previousLesson: original.result.lesson,
      parentTaskId: original.id
    });
    original.revisionTaskId = revised.id;
    original.status = "revision_in_progress";
    addEvent("task_revision", `Revision task ${revised.id} created from ${original.id}.`, {
      taskId: original.id, revisionTaskId: revised.id
    });
    res.status(201).json({ originalTask: original, revisedTask: revised });
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.post("/api/tasks/run", async (req, res) => {
  const topic = String(req.body.topic || "").trim();
  const sourceText = String(req.body.sourceText || "").trim();
  if (!topic) return res.status(400).json({ error: "A topic is required." });
  if (topic.length > 160 || sourceText.length > 12000) {
    return res.status(400).json({ error: "Topic or source text exceeds the demo limits." });
  }
  try {
    const task = await runEducationTask({ topic, sourceText });
    res.status(201).json({ task });
  } catch (error) {
    res.status(409).json({ error: error.message });
  }
});

app.post("/api/agents/:id/pause", (req, res) => {
  const agent = agents.find((item) => item.id === req.params.id);
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  agent.status = "paused";
  addEvent("control", `${agent.name} was paused by the human operator.`, { agentId: agent.id });
  res.json({ agent });
});

app.post("/api/agents/:id/resume", (req, res) => {
  const agent = agents.find((item) => item.id === req.params.id);
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  agent.status = "active";
  addEvent("control", `${agent.name} was resumed by the human operator.`, { agentId: agent.id });
  res.json({ agent });
});

app.listen(PORT, () => {
  console.log(`EduMesh API listening on http://localhost:${PORT}`);
});
