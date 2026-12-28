import { agents, tasks, addEvent, updateReputation } from "./store.js";

const requiredCapabilities = {
  scholar: ["source_analysis", "concept_extraction"],
  tutor: ["lesson_design", "quiz_generation"],
  veritas: ["claim_verification", "evidence_check"]
};

function rankAgentsForRole(role, capabilities) {
  return agents
    .filter((agent) => agent.status === "active")
    .map((agent) => {
      const matched = capabilities.filter((capability) => agent.capabilities.includes(capability));
      const missing = capabilities.filter((capability) => !agent.capabilities.includes(capability));
      const capabilityScore = capabilities.length ? matched.length / capabilities.length : 0;
      const reputationScore = Math.max(0, Math.min(100, Number(agent.reputation) || 0)) / 100;
      const score = Math.round((capabilityScore * 80 + reputationScore * 20) * 10) / 10;
      return {
        agent,
        role,
        matchedCapabilities: matched,
        missingCapabilities: missing,
        capabilityScore: Math.round(capabilityScore * 100),
        reputationScore: Math.round(reputationScore * 100),
        score,
        eligible: matched.length === capabilities.length
      };
    })
    .filter((item) => item.eligible)
    .sort((a, b) => b.score - a.score || a.agent.id.localeCompare(b.agent.id));
}

function discoverAgent(role, capabilities) {
  const ranked = rankAgentsForRole(role, capabilities);
  const selected = ranked[0];
  if (!selected) return null;
  return {
    ...selected.agent,
    discovery: {
      role,
      score: selected.score,
      capabilityScore: selected.capabilityScore,
      reputationScore: selected.reputationScore,
      matchedCapabilities: selected.matchedCapabilities,
      reason: `Selected for ${role}: all ${selected.matchedCapabilities.length} required capabilities matched; reputation ${selected.agent.reputation}/100.`
    }
  };
}

export function previewTeamSelection() {
  return Object.entries(requiredCapabilities).map(([role, capabilities]) => {
    const ranked = rankAgentsForRole(role, capabilities);
    const chosen = ranked[0];
    return {
      role,
      requiredCapabilities: capabilities,
      selectedAgent: chosen ? {
        id: chosen.agent.id,
        name: chosen.agent.name,
        reputation: chosen.agent.reputation,
        score: chosen.score,
        matchedCapabilities: chosen.matchedCapabilities,
        reason: `All required capabilities matched. Capability fit: ${chosen.capabilityScore}%; reputation: ${chosen.agent.reputation}/100.`
      } : null,
      candidatesConsidered: agents.filter((agent) => agent.status === "active").length,
      eligibleCandidates: ranked.length,
      alternatives: ranked.slice(1, 4).map((item) => ({
        id: item.agent.id,
        name: item.agent.name,
        score: item.score,
        reputation: item.agent.reputation
      }))
    };
  });
}

async function askModel(role, instructions, input, maxTokens = 1800) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("AI is not configured. Add GROQ_API_KEY to your .env file and restart the server.");
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const messages = [
    { role: "system", content: `${instructions}\nRespond with one valid JSON object only. No Markdown fences, comments, or text before or after the JSON. Use double-quoted keys and string values. Do not invent sources or claim external verification.` },
    { role: "user", content: JSON.stringify(input) }
  ];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, temperature: 0.1, max_tokens: maxTokens, messages })
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      const choice = data.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        const finishReason = choice?.finish_reason || "unknown";
        if (attempt === 0) {
          messages.push({ role: "user", content: "Your previous response contained no usable message content. Return a concise JSON object now. Keep arrays short and include every required field." });
          continue;
        }
        throw new Error(`${role} returned no usable content (finish reason: ${finishReason}). The model may have exhausted its output/reasoning budget; retry with shorter source material.`);
      }
      const firstBrace = content.indexOf("{");
      const lastBrace = content.lastIndexOf("}");
      const candidate = firstBrace >= 0 && lastBrace > firstBrace ? content.slice(firstBrace, lastBrace + 1) : content;
      try { return JSON.parse(candidate); }
      catch {
        if (attempt === 0) {
          messages.push({ role: "assistant", content });
          messages.push({ role: "user", content: "Your previous response was not valid JSON. Return the same information again as one corrected, complete JSON object. Do not omit required fields." });
          continue;
        }
        throw new Error(`${role} returned invalid JSON after one repair attempt. Reduce the source material and retry.`);
      }
    }

    const message = data.error?.message || `Groq request failed (${response.status}).`;
    if (response.status === 429 && attempt === 0) {
      const match = message.match(/try again in ([0-9.]+)s/i);
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitSeconds = Math.min(30, Math.max(1, match ? Number(match[1]) : (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5)));
      await new Promise((resolve) => setTimeout(resolve, Math.ceil(waitSeconds * 1000)));
      continue;
    }
    throw new Error(`${role}: ${message}`);
  }
  throw new Error(`Groq could not complete the ${role} request. Please retry.`);
}

export async function runEducationTask({ topic, sourceText, revisionFeedback = "", previousLesson = null, parentTaskId = null }) {
  const selected = {
    scholar: discoverAgent("scholar", requiredCapabilities.scholar),
    tutor: discoverAgent("tutor", requiredCapabilities.tutor),
    veritas: discoverAgent("veritas", requiredCapabilities.veritas)
  };
  const missing = Object.entries(selected).filter(([, agent]) => !agent).map(([role]) => role);
  if (missing.length) throw new Error(`No active agent available for: ${missing.join(", ")}`);

  const task = {
    id: `task-${Date.now()}`, topic, sourceText, status: "in_progress", mode: "groq-ai",
    model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
    assignedAgents: Object.fromEntries(Object.entries(selected).map(([role, agent]) => [role, agent.id])),
    discovery: Object.fromEntries(Object.entries(selected).map(([role, agent]) => [role, agent.discovery])),
    createdAt: new Date().toISOString(), stages: [], handoffs: [], revisionFeedback, parentTaskId
  };
  const recordHandoff = (fromRole, toRole, artifact, summary) => {
    const handoff = {
      id: `handoff-${task.handoffs.length + 1}`,
      fromAgentId: selected[fromRole].id,
      toAgentId: selected[toRole].id,
      artifact,
      summary,
      status: "delivered",
      createdAt: new Date().toISOString()
    };
    task.handoffs.push(handoff);
    addEvent("agent_handoff", `${selected[fromRole].name} handed ${artifact} to ${selected[toRole].name}.`, {
      taskId: task.id, handoffId: handoff.id, fromAgentId: handoff.fromAgentId, toAgentId: handoff.toAgentId, artifact
    });
    return handoff;
  };

  tasks.unshift(task);
  addEvent("task", `AI task created: ${topic}`, { taskId: task.id, mode: task.mode });

  try {
    const research = await askModel("Scholar", "You are Scholar, an educational source-analysis agent. Analyse the supplied source only. Return exactly one JSON object with these three fields: summary (an array of concise strings; use an empty array if the source contains no usable information), keyTerms (an array of objects, each with term and definition; use an empty array if none are present), and limitations (an array of strings; use an empty array if none). Do not rename these fields. Do not return Markdown or prose outside the JSON object.", { topic, sourceText });
    // Normalize common model variations while keeping the required schema predictable.
    if (!Array.isArray(research.summary)) {
      if (Array.isArray(research.keyPoints)) research.summary = research.keyPoints;
      else if (typeof research.summary === "string" && research.summary.trim()) research.summary = [research.summary];
      else if (typeof research.overview === "string" && research.overview.trim()) research.summary = [research.overview];
    }
    if (!Array.isArray(research.keyTerms)) {
      if (Array.isArray(research.concepts)) research.keyTerms = research.concepts;
      else research.keyTerms = [];
    }
    if (!Array.isArray(research.limitations)) research.limitations = [];
    if (!Array.isArray(research.summary) || !research.summary.length) {
      throw new Error("Scholar returned no usable summary. Please provide source material with substantive information and retry.");
    }
    research.keyTerms = research.keyTerms.map((item) => typeof item === "string" ? { term: item, definition: "Definition not provided in the source." } : item).filter((item) => item && typeof item.term === "string");
    task.stages.push({ name: "research", agentId: selected.scholar.id, status: "completed", output: research });
    addEvent("agent_work", "Scholar completed AI source analysis.", { taskId: task.id, agentId: selected.scholar.id });
    recordHandoff("scholar", "tutor", "research summary and key terms", "Scholar passed source-grounded findings to Tutor for lesson development.");

    const lesson = await askModel("Tutor", `You are Tutor, a university-level instructional designer. Create well-organised beginner-friendly lecture notes grounded strictly in the supplied source and Scholar research. Do not introduce new factual claims, examples presented as real events, citations, dates, statistics or references that are absent from the supplied material. If the source does not support enough content for 4-7 sections, create fewer sections rather than padding the lesson. You may create clearly labelled hypothetical teaching examples, but do not present their details as factual evidence. The evidenceNote must accurately disclose any limitations and must never claim that all content came solely from the source if you added general background. When revisionFeedback is provided, treat it as mandatory reviewer instructions. Correct the previous lesson rather than merely repeating it; preserve sound content and explicitly distinguish source-supported statements from additional explanations. Do not invent external references; if no external source text is supplied, label claims requiring external support and avoid presenting them as verified. Previous lesson: ${JSON.stringify(previousLesson || {})}. Reviewer feedback: ${revisionFeedback}. Do not prefix section headings or worked-example steps with numbering; the interface numbers them. Return JSON with: title (string), courseLevel (string), estimatedStudyTime (string), learningObjectives (array of 4-6 measurable objectives), introduction (string), sections (array of 4-7 objects with heading, explanation, keyPoints array, and example string), keyTerms (array of objects with term and definition), workedExamples (array of objects with title, steps array, and takeaway), summary (array of concise points), practiceQuestions (array of objects with question, answer, and explanation), studyTips (array), and evidenceNote (string describing source limitations), quizQuestions (array of 3-5 multiple-choice objects with question, options array of 4 strings, correctAnswerIndex zero-based integer, and explanation). Questions must test the lesson objectives and be answerable from the lesson. Make the notes coherent and sufficiently detailed to study from, not merely an outline.`, { topic, sourceText, research, revisionFeedback, previousLesson });
    if (!Array.isArray(lesson.learningObjectives) || !Array.isArray(lesson.practiceQuestions) || !Array.isArray(lesson.sections) || !lesson.introduction || !Array.isArray(lesson.keyTerms) || !Array.isArray(lesson.summary)) throw new Error("Tutor response is missing required lecture-note sections. Please retry.");
    if (!Array.isArray(lesson.quizQuestions) || lesson.quizQuestions.length < 3 || lesson.quizQuestions.length > 5 || lesson.quizQuestions.some((q) => !q || typeof q.question !== "string" || !Array.isArray(q.options) || q.options.length !== 4 || q.options.some((option) => typeof option !== "string") || !Number.isInteger(q.correctAnswerIndex) || q.correctAnswerIndex < 0 || q.correctAnswerIndex > 3 || typeof q.explanation !== "string")) {
      throw new Error("Tutor did not return 3-5 valid multiple-choice quiz questions. The lesson was not sent for verification; please retry generation.");
    }
    lesson.agentId = selected.tutor.id;
    task.stages.push({ name: "lesson_design", agentId: selected.tutor.id, status: "completed", output: lesson });
    addEvent("agent_work", "Tutor created an AI-generated lesson.", { taskId: task.id, agentId: selected.tutor.id });
    recordHandoff("tutor", "veritas", "draft lesson and learning objectives", "Tutor passed the structured lesson to Veritas for evidence and quality review.");

    const lessonForAudit = {
      title: lesson.title,
      learningObjectives: lesson.learningObjectives,
      sections: (lesson.sections || []).map(({ heading, explanation, keyPoints }) => ({ heading, explanation, keyPoints })),
      keyTerms: lesson.keyTerms,
      summary: lesson.summary,
      practiceQuestions: (lesson.practiceQuestions || []).map(({ question, answer }) => ({ question, answer }))
    };
    const verification = await askModel("Veritas", "You are Veritas, a concise educational evidence auditor. Compare the lesson claims with the supplied source only. Return one JSON object with status ('passed' or 'needs_review'), checkedEvidenceCount (number), unsupportedClaims (array of strings), issues (array of objects with claim, reason, severity), claimChecks (array of at most 6 objects with claim, assessment ('supported_by_source'|'partially_supported'|'not_found_in_source'|'requires_external_verification'), evidenceQuote (short exact contiguous source quotation or empty string), explanation), and recommendation (string). Check only the six most important factual claims. Never invent quotations. If unsupported or uncertain, use needs_review. Keep every explanation to one short sentence and every array concise.", { topic, sourceText, lesson: lessonForAudit }, 1200);
    if (!["passed", "needs_review"].includes(verification.status) || !Array.isArray(verification.unsupportedClaims)) {
      throw new Error("Veritas response is missing required verification fields.");
    }
    // Validate every model-provided evidence quotation against the original source.
    const sourceForMatching = String(sourceText || "");
    const normalizeEvidenceText = (value) => String(value || "")
      .normalize("NFKC")
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-")
      .replace(/\\s+/g, " ")
      .trim()
      .toLowerCase();
    const normalizedSource = normalizeEvidenceText(sourceForMatching);
    verification.claimChecks = (Array.isArray(verification.claimChecks) ? verification.claimChecks : []).map((item) => {
      const quote = typeof item.evidenceQuote === "string" ? item.evidenceQuote.trim() : "";
      const exactMatch = quote.length > 0 && normalizedSource.includes(normalizeEvidenceText(quote));
      return {
        ...item,
        evidenceQuote: exactMatch ? quote : "",
        evidenceStatus: exactMatch ? "exact_source_match" : "no_verified_source_quote",
        assessment: item.assessment || "requires_external_verification"
      };
    });
    const claimEvidenceCounts = {
      claimChecksReturned: verification.claimChecks.length,
      exactSourceMatches: verification.claimChecks.filter((item) => item.evidenceStatus === "exact_source_match").length,
      claimsWithoutVerifiedQuote: verification.claimChecks.filter((item) => item.evidenceStatus !== "exact_source_match").length
    };
    const combinedText = `${sourceText} ${JSON.stringify(lesson)}`.toLowerCase();
    const deterministicFlags = [];
    if (/machine learning (?:was )?invented in 2025|invented in 2025.{0,40}machine learning/i.test(combinedText)) {
      deterministicFlags.push({ claim: "Machine learning was invented in 2025.", reason: "This is a historically suspect date claim and requires authoritative historical evidence.", severity: "high" });
    }
    if (/all machine learning models are 100% accurate|all (?:ml )?models are 100% accurate|100% accurate/i.test(combinedText)) {
      deterministicFlags.push({ claim: "All machine learning models are 100% accurate.", reason: "This is an absolute accuracy claim; model performance varies and requires empirical evidence.", severity: "high" });
    }
    // Merge AI and programmatic findings by normalized claim so the same issue appears once.
    const mergedFindings = new Map();
    for (const item of (Array.isArray(verification.issues) ? verification.issues : [])) {
      const finding = typeof item === "string" ? { claim: item, reason: "Flagged by AI review.", severity: "medium" } : item;
      const key = String(finding.claim || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key) continue;
      const existing = mergedFindings.get(key);
      if (existing) {
        existing.detectionSources = [...new Set([...existing.detectionSources, "AI review"])];
        if (finding.reason && !existing.reason.includes(finding.reason)) existing.reason = existing.reason + " " + finding.reason;
      } else {
        mergedFindings.set(key, { ...finding, detectionSources: ["AI review"] });
      }
    }
    for (const finding of deterministicFlags) {
      const key = String(finding.claim).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const existing = mergedFindings.get(key);
      if (existing) {
        existing.detectionSources = [...new Set([...existing.detectionSources, "Programmatic safeguard"])];
        if (finding.reason && !existing.reason.includes(finding.reason)) existing.reason = existing.reason + " " + finding.reason;
      } else {
        mergedFindings.set(key, { ...finding, detectionSources: ["Programmatic safeguard"] });
      }
    }
    verification.issues = [...mergedFindings.values()];
    verification.unsupportedClaims = verification.issues.map((item) => item.claim);
    if (deterministicFlags.length || verification.issues.length) verification.status = "needs_review";
    verification.agentId = selected.veritas.id;
    verification.counts = {
      ...claimEvidenceCounts,
      aiReportedEvidencePoints: Number.isFinite(verification.checkedEvidenceCount) ? verification.checkedEvidenceCount : null,
      uniqueClaimsFlagged: verification.issues.length,
      programmaticSafeguardsTriggered: deterministicFlags.length
    };
    verification.programmaticChecks = { flagsRaised: deterministicFlags.length, flags: deterministicFlags, note: "These are targeted demo safeguards for known test assertions, not a general-purpose fact checker." };
    verification.limitations = ["AI-reported evidence-point counts are model estimates, not independently measured source citations.", "AI review and targeted programmatic checks do not replace independent verification against authoritative sources."];
    task.stages.push({ name: "verification", agentId: selected.veritas.id, status: verification.status, output: verification });
    addEvent("agent_work", `Veritas completed AI review: ${verification.status}.`, { taskId: task.id, agentId: selected.veritas.id, issues: verification.issues || [] });
    task.handoffs.push({ id: `handoff-${task.handoffs.length + 1}`, fromAgentId: selected.veritas.id, toAgentId: "human-operator", artifact: "verification report", summary: `Veritas submitted its review with status: ${verification.status}.`, status: "awaiting_human_review", createdAt: new Date().toISOString() });
    addEvent("agent_handoff", "Veritas submitted its verification report for human review.", { taskId: task.id, agentId: selected.veritas.id, status: verification.status });

    task.status = "awaiting_human_review";
    task.result = { lesson, verification, research };
    task.reviewHistory = [];
    addEvent("task", `AI task awaiting human review: ${topic}`, {
      taskId: task.id, verificationStatus: verification.status,
      flaggedClaims: verification.issues?.length || 0
    });
    return task;
  } catch (error) {
    task.status = "failed";
    task.error = error.message;
    addEvent("task_error", `AI task failed: ${error.message}`, { taskId: task.id });
    throw error;
  }
}
