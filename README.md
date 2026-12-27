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

## Current status
Initial scaffold. The first milestone is agent registration, capability-based discovery and a working three-agent educational task.
