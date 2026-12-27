# EduMesh AI

A trusted multi-agent network for collaborative educational content development.

## Hackathon challenge
Build a network where AI agents can discover one another, establish identity, collaborate on a task, build or lose reputation, and remain under human control.

## MVP agents
- **Scholar Agent** — researches supplied learning material and extracts supported concepts.
- **Tutor Agent** — turns research into a structured beginner-friendly lesson and practice questions.
- **Veritas Agent** — checks claims against the supplied source material and flags unsupported statements.

## Core requirements
1. Agent profiles: capabilities, owner, permissions and identity.
2. Autonomous discovery: match agents to tasks by capability.
3. Teamwork: three agents complete one educational task.
4. Trust: reputation changes based on verified task outcomes, not unverified star ratings.
5. Human control: inspect activity and pause or stop execution.
6. Security demonstrations: impersonation, fake reviews and bad work.

## Initial technical approach
- Frontend: React + Vite
- Backend: Node.js + Express
- AI: provider-independent adapter; deterministic demo mode first
- Storage: in-memory MVP store initially, with persistence added after the workflow works

## Run locally
```bash
npm install
npm run dev
```

The development server starts the API and frontend separately. See the scripts in `package.json`.

## Safety
Use synthetic demo data only. Do not include passwords, API keys or real personal data in the repository. The demo agents must not contact real people, spend money or post to public services.

## API routes
- `GET /api/health` — API health and current mode.
- `GET /api/agents` — agent directory.
- `GET /api/agents/discover?capabilities=lesson_design` — capability-based discovery.
- `POST /api/tasks/run` — run the three-agent educational workflow. JSON body: `{ "topic": "...", "sourceText": "..." }`.
- `POST /api/security/demo` — run the three controlled security demonstrations.
- `POST /api/agents/:id/pause` and `/resume` — human controls.
- `GET /api/events` — activity and audit events.

## Security demo notes
The security demonstration uses ephemeral Ed25519 keypairs generated when the server starts. It tests a valid internal proof against a forged signature, rejects a review that is not linked to a completed task, and flags a claim absent from the supplied source. This is a hackathon demonstration, not production-grade decentralised identity or a complete factuality detector. Keys, agents, tasks and reviews are currently in memory and reset when the server restarts.

## Current status
The initial MVP now includes an agent registry, capability discovery, pause/resume controls, a deterministic three-agent education workflow, task-linked review validation, Ed25519 identity-proof demonstration, source-traceability checks and a dashboard security test panel.

**Important:** The agents currently use deterministic demo logic. No external AI model has been connected yet. The source checker tests whether claims appear in supplied text; it does not prove that the source itself is correct.


## Connect the real AI model (Groq Free tier)
EduMesh uses one hosted model with three distinct agent instructions: Scholar (source analysis), Tutor (lesson design), and Veritas (critical evidence review). The default model is `openai/gpt-oss-20b`.

1. Create a Groq account at https://console.groq.com/ and create an API key.
2. In the project root, copy `.env.example` to a new file named `.env`.
3. Replace `your_groq_api_key_here` with your key. Keep the key private; never commit `.env`.
4. Run `npm install` and restart the app with `npm run dev`.
5. Check `GET /api/health`: mode should be `groq-ai`.
6. Submit a topic and source text from the dashboard. The task should show three AI-generated stages.

If you have not configured a key, the API reports `not-configured` and task execution returns a clear setup error. No paid tier is required for the documented Groq Free plan, but quotas apply and may change. Check your own Groq Console Limits page before the demo.

The API key is read only by the backend through environment variables. Do not put it in React/Vite code, browser storage, GitHub, screenshots or the hackathon submission.