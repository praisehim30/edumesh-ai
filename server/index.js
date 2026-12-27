import express from "express";
import cors from "cors";
import { agents, tasks, events, reviews, addEvent } from "./store.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", name: "EduMesh AI API", mode: "deterministic-demo" });
});

app.get("/api/agents", (_req, res) => {
  res.json({ agents });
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
app.get("/api/tasks", (_req, res) => res.json({ tasks }));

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
