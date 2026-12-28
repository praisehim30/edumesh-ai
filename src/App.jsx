import { useEffect, useState } from "react";
import { Activity, Bot, ShieldCheck, Network, Pause, Play, Search, GraduationCap } from "lucide-react";

const capabilityLabels = {
  source_analysis: "Source analysis",
  concept_extraction: "Concept extraction",
  reference_mapping: "Reference mapping",
  lesson_design: "Lesson design",
  simplification: "Simplification",
  quiz_generation: "Quiz generation",
  claim_verification: "Claim verification",
  quality_review: "Quality review",
  evidence_check: "Evidence check"
};

export default function App() {
  const [agents, setAgents] = useState([]);
  const [trustLeaderboard, setTrustLeaderboard] = useState([]);
  const [events, setEvents] = useState([]);
  const [health, setHealth] = useState("Checking");
  const [query, setQuery] = useState("lesson_design");
  const [matches, setMatches] = useState([]);
  const [busy, setBusy] = useState(false);
  const [topic, setTopic] = useState("Introduction to supervised machine learning");
  const [sourceText, setSourceText] = useState("Supervised learning is a type of machine learning where a model learns from labelled examples. Each training example contains input data and a known target output. Classification predicts categories, while regression predicts continuous numerical values.");
  const [taskResult, setTaskResult] = useState(null);
  const [taskHistory, setTaskHistory] = useState([]);
  const [publishedLessons, setPublishedLessons] = useState([]);
  const [selectedPublished, setSelectedPublished] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState([]);
  const [quizResult, setQuizResult] = useState(null);
  const [quizAttempts, setQuizAttempts] = useState([]);
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizError, setQuizError] = useState("");
  const [learner, setLearner] = useState(null);
  const [learnerName, setLearnerName] = useState("");
  const [learnerError, setLearnerError] = useState("");
  const [learnerBusy, setLearnerBusy] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [taskError, setTaskError] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [securityResults, setSecurityResults] = useState([]);
  const [securityBusy, setSecurityBusy] = useState(false);

  async function refresh() {
    try {
      const [agentRes, eventRes, healthRes, trustRes, taskRes, publishedRes] = await Promise.all([
        fetch("/api/agents"), fetch("/api/events"), fetch("/api/health"), fetch("/api/trust/leaderboard"), fetch("/api/tasks"), fetch("/api/lessons/published")
      ]);
      const [agentData, eventData, healthData, trustData, taskData, publishedData] = await Promise.all([
        agentRes.json(), eventRes.json(), healthRes.json(), trustRes.json(), taskRes.json(), publishedRes.json()
      ]);
      setAgents(agentData.agents);
      setTrustLeaderboard(trustData.leaderboard || []);
      setEvents(eventData.events);
      setTaskHistory(Array.isArray(taskData.tasks) ? taskData.tasks : []);
      setPublishedLessons(Array.isArray(publishedData.lessons) ? publishedData.lessons : []);
      setHealth(healthData.status === "ok" ? "Operational" : "Unavailable");
    } catch {
      setHealth("API unavailable");
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    const token = localStorage.getItem("edumesh-learner-token");
    if (!token) return;
    fetch("/api/learners/me", { headers: { Authorization: "Bearer " + token } })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Learner session is invalid.");
        setLearner({ ...data.learner, token });
      })
      .catch(() => localStorage.removeItem("edumesh-learner-token"));
  }, []);

  useEffect(() => {
    if (learner?.token && selectedPublished?.id) {
      loadLearnerAttempts(selectedPublished.id, learner.token);
    }
  }, [learner?.id, selectedPublished?.id]);

  async function registerLearner() {
    setLearnerBusy(true); setLearnerError("");
    try {
      const response = await fetch("/api/learners", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: learnerName })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Learner profile could not be created.");
      localStorage.setItem("edumesh-learner-token", data.learner.token);
      setLearner(data.learner);
      setLearnerName("");
    } catch (error) { setLearnerError(error.message); }
    finally { setLearnerBusy(false); }
  }

  async function loadLearnerAttempts(lessonId, token = learner?.token) {
    if (!token) { setQuizAttempts([]); return; }
    try {
      const response = await fetch("/api/lessons/published/" + lessonId + "/attempts", {
        headers: { Authorization: "Bearer " + token }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load previous attempts.");
      setQuizAttempts(data.attempts || []);
      setQuizError("");
    } catch (error) { setQuizError(error.message); }
  }

  function switchLearner() {
    localStorage.removeItem("edumesh-learner-token");
    setLearner(null); setQuizAttempts([]); setQuizResult(null);
    setQuizAnswers([]); setLearnerError(""); setQuizError("");
  }

  async function openPublishedLesson(item) {
    setSelectedPublished(item); setQuizAnswers([]); setQuizResult(null);
    setQuizAttempts([]); setQuizError("");
  }

  async function loadTask(taskId) {
    setHistoryLoading(true); setHistoryError(""); setTaskError("");
    try {
      const response = await fetch("/api/tasks");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load task history.");
      const selected = (data.tasks || []).find((item) => item.id === taskId);
      if (!selected) throw new Error("This task is no longer available in the current server session.");
      setTaskResult(selected);
      setReviewNote("");
      document.getElementById("task-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) { setHistoryError(error.message); }
    finally { setHistoryLoading(false); }
  }

  async function discover() {
    setBusy(true);
    try {
      const response = await fetch("/api/agents/discover?capabilities=" + encodeURIComponent(query));
      const data = await response.json();
      setMatches(data.matches || []);
    } finally {
      setBusy(false);
    }
  }

  async function runSecurityDemo() {
    setSecurityBusy(true);
    try {
      const response = await fetch("/api/security/demo", { method: "POST" });
      const data = await response.json();
      setSecurityResults(data.results || []);
      await refresh();
    } finally {
      setSecurityBusy(false);
    }
  }

  async function runTask() {
    setBusy(true); setTaskError(""); setTaskResult(null);
    try {
      const response = await fetch("/api/tasks/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic, sourceText }) });
      const raw = await response.text();
      let data;
      try { data = raw ? JSON.parse(raw) : {}; }
      catch { throw new Error("The server returned an incomplete response. Check the API terminal before retrying; your task may already have been saved."); }
      if (!response.ok) throw new Error(data.error || "Task failed");
      if (!data.task) throw new Error("The server response did not include a task. Check Task History before retrying.");
      setTaskResult(data.task); await refresh();
    } catch (error) { setTaskError(error.message); } finally { setBusy(false); }
  }

  async function submitHumanReview(action) {
    if (!taskResult?.id) return;
    if (action !== "approve" && !reviewNote.trim()) {
      setTaskError("Add a note when requesting changes or rejecting a lesson.");
      return;
    }
    setReviewBusy(true); setTaskError("");
    try {
      const response = await fetch(`/api/tasks/${taskResult.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: reviewNote })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Review could not be saved.");
      setTaskResult(data.task);
      setReviewNote("");
      await refresh();
    } catch (error) { setTaskError(error.message); }
    finally { setReviewBusy(false); }
  }

  async function publishLesson() {
    if (!taskResult?.id) return;
    setReviewBusy(true); setTaskError("");
    try {
      const response = await fetch(`/api/tasks/${taskResult.id}/publish`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Lesson could not be published.");
      setTaskResult(data.task);
      await refresh();
    } catch (error) { setTaskError(error.message); }
    finally { setReviewBusy(false); }
  }

  async function runRevision() {
    if (!taskResult?.id) return;
    setReviewBusy(true); setTaskError("");
    try {
      const response = await fetch(`/api/tasks/${taskResult.id}/revise`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Revision could not be started.");
      setTaskResult(data.revisedTask);
      setReviewNote("");
      await refresh();
    } catch (error) { setTaskError(error.message); }
    finally { setReviewBusy(false); }
  }

  async function control(agent, action) {
    await fetch(`/api/agents/${agent.id}/${action}`, { method: "POST" });
    await refresh();
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-mark"><Network size={21}/></span><span>EduMesh<span className="brand-ai"> AI</span><small>TRUSTED EDUCATIONAL AGENT NETWORK</small></span></a>
        <div className="status"><span className="pulse"/> {health}</div>
      </header>

      <section className="hero hero-layout">
        <div className="hero-copy">
          <div className="eyebrow"><GraduationCap size={15}/> MULTI-AGENT LEARNING NETWORK</div>
          <h1>Intelligence works<br/><span>better together.</span></h1>
          <p>Discover specialised educational agents, coordinate their work and make every contribution accountable.</p>
          <div className="hero-meta"><span><Bot size={15}/> {agents.length} registered agents</span><span><ShieldCheck size={15}/> Human-supervised</span><span><Activity size={15}/> AI-powered prototype</span></div>
        </div>
        <div className="hero-art"><img src="/hero-learning-network.svg" alt="Three connected AI learning agents representing research, tutoring and verification"/></div>
      </section>

      <section className="section-head"><div><div className="eyebrow">NETWORK DIRECTORY</div><h2>Agent registry</h2><p>Registered identities, capabilities and permissions.</p></div><span className="count">{agents.length} AGENTS</span></section>

      <section className="agent-grid">
        {agents.map((agent, index) => (
          <article className="agent-card" key={agent.id}>
            <div className="card-top"><div className={"agent-icon icon-" + index}><Bot size={22}/></div><span className={"agent-state " + agent.status}>{agent.status}</span></div>
            <h3>{agent.name}</h3><p className="role">{agent.role} · {agent.id}</p>
            <p className="description">{agent.description}</p>
            <div className="capabilities">{agent.capabilities.map((cap) => <span key={cap}>{capabilityLabels[cap] || cap}</span>)}</div>
            <div className="reputation"><div><span>Reputation</span><strong>{agent.reputation}/100</strong></div><div className="meter"><i style={{width: agent.reputation + "%"}}/></div></div>
            <div className="permissions"><strong>PERMISSIONS</strong><p>{agent.permissions.join(" · ")}</p></div>
            <button className="control-btn" onClick={() => control(agent, agent.status === "active" ? "pause" : "resume")}>{agent.status === "active" ? <Pause size={14}/> : <Play size={14}/>} {agent.status === "active" ? "Pause agent" : "Resume agent"}</button>
          </article>
        ))}
      </section>

      <section className="panel trust-panel">
        <div className="eyebrow">TRUST AND REPUTATION ENGINE</div>
        <h2>Agent trust leaderboard</h2>
        <p>Reputation changes are recorded with reasons and retained across server restarts on this host. Review ratings alone do not automatically increase trust.</p>
        <div className="match-list">
          {trustLeaderboard.map((profile, index) => (
            <div className="match" key={profile.agentId}>
              <span><strong>{index + 1}. {profile.name}</strong><small>{profile.trustLevel} trust · {profile.reputationEvents} reputation events · {profile.positiveEvents} positive / {profile.negativeEvents} negative</small></span>
              <b>{profile.reputation}/100</b>
            </div>
          ))}
          {trustLeaderboard.length === 0 && <div className="empty">Trust profiles will appear when the API is available.</div>}
        </div>
      </section>

      <section className="panel task-history-panel">
        <div className="eyebrow">TASK LIBRARY</div>
        <h2>Task history</h2>
        <p>Open a previous lesson to inspect its agent handoffs, verification report, reviewer decisions and revision chain.</p>
        <div className="task-history-list">
          {taskHistory.length === 0 ? <div className="empty">No tasks in this server session yet. Generate a lesson to start your history.</div> : taskHistory.map((item) => (
            <button type="button" className={"task-history-item" + (taskResult?.id === item.id ? " selected" : "")} key={item.id} onClick={() => loadTask(item.id)} disabled={historyLoading}>
              <span className="task-history-main"><strong>{item.result?.lesson?.title || item.topic || "Untitled task"}</strong><small>{item.id} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "Date unavailable"}</small></span>
              <span className={"task-history-status status-" + item.status}>{String(item.status || "unknown").replaceAll("_", " ")}</span>
            </button>
          ))}
        </div>
        {historyLoading && <p className="review-status">Loading selected task…</p>}
        {historyError && <p className="error">{historyError}</p>}
        <p className="history-note">Task history is saved by the server and restored when it restarts on a host with persistent storage.</p>
      </section>

      <section className="panel published-panel">
        <div className="eyebrow">LEARNER LIBRARY</div>
        <h2>Published lessons</h2>
        <p>Approved lessons published by a human reviewer are available through the public lessons API.</p>
        <div className="task-history-list">
          {publishedLessons.length === 0 ? <div className="empty">No lessons have been published yet.</div> : publishedLessons.map((item) => (
            <button type="button" className="task-history-item" key={item.id} onClick={() => openPublishedLesson(item)}>
              <span className="task-history-main"><strong>{item.lesson.title || item.topic}</strong><small>Published {item.publication?.publishedAt ? new Date(item.publication.publishedAt).toLocaleString() : ""}</small></span>
              <span className="task-history-status status-published">published</span>
            </button>
          ))}
        </div>
        {selectedPublished && (
          <div className="learner-lesson">
            <h3>{selectedPublished.lesson.title || selectedPublished.topic}</h3>
            <p>{selectedPublished.lesson.introduction}</p>
            <section className="note-section learner-identity">
              {learner ? (
                <>
                  <p>Signed in as <strong>{learner.name}</strong>.</p>
                  <button type="button" className="control-btn" onClick={switchLearner}>Use another learner</button>
                </>
              ) : (
                <>
                  <h4>Learner profile</h4>
                  <p>Create a learner identity to submit this quiz and keep your own attempt history. Your profile stays in this browser.</p>
                  <label htmlFor="learnerName">Learner name</label>
                  <input id="learnerName" value={learnerName} maxLength={60} onChange={(event) => setLearnerName(event.target.value)} placeholder="Enter your name" />
                  <button type="button" className="primary-btn" onClick={registerLearner} disabled={learnerBusy || !learnerName.trim()}>{learnerBusy ? "Creating profile..." : "Continue as learner"}</button>
                  {learnerError && <p className="error">{learnerError}</p>}
                </>
              )}
            </section>
            {(selectedPublished.lesson.sections || []).map((section, index) => (
              <section className="note-section" key={index}>
                <h4>{section.heading}</h4><p>{section.explanation}</p>
                {section.keyPoints?.length > 0 && <ul>{section.keyPoints.map((point, n) => <li key={n}>{point}</li>)}</ul>}
              </section>
            ))}
            {learner && <section className="note-section">
              <h4>Your previous quiz attempts</h4>
              {quizAttempts.length === 0 ? <p>No attempts recorded for this learner yet.</p> : quizAttempts.map((attempt, index) => <p key={attempt.id || index}>Attempt {index + 1}: <strong>{attempt.score}/{attempt.total} · {attempt.total ? Math.round(attempt.score / attempt.total * 100) : 0}%</strong> · {attempt.submittedAt ? new Date(attempt.submittedAt).toLocaleString() : "Date unavailable"}</p>)}
            </section>}
            <h3>Knowledge check</h3>
            {(selectedPublished.lesson.quizQuestions || []).length === 0 ? <p>This published lesson has no generated quiz. Generate a new lesson with the updated Tutor agent to include an assessment.</p> : (
              <>
                {(selectedPublished.lesson.quizQuestions || []).map((question, index) => (
                  <fieldset className="note-section" key={index}>
                    <legend><strong>{index + 1}. {question.question}</strong></legend>
                    {(question.options || []).map((option, optionIndex) => (
                      <label key={optionIndex} className="quiz-option">
                        <input type="radio" name={"quiz-" + selectedPublished.id + "-" + index} checked={quizAnswers[index] === optionIndex} disabled={Boolean(quizResult)} onChange={() => setQuizAnswers((current) => { const next = [...current]; next[index] = optionIndex; return next; })} />
                        {option}
                      </label>
                    ))}
                    {quizResult && <p>{quizResult.results[index]?.correct ? "Correct." : "Not quite."} {quizResult.results[index]?.explanation}</p>}
                  </fieldset>
                ))}
                {!quizResult ? <button className="primary-btn" disabled={!learner || quizBusy || selectedPublished.lesson.quizQuestions.some((_, index) => !Number.isInteger(quizAnswers[index]))} onClick={async () => {
                  setQuizBusy(true); setQuizError("");
                  try {
                    const response = await fetch("/api/lessons/published/" + selectedPublished.id + "/attempts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + learner.token }, body: JSON.stringify({ answers: quizAnswers }) });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error || "Assessment could not be submitted.");
                    setQuizResult(data);
                    await loadLearnerAttempts(selectedPublished.id, learner.token);
                    await refresh();
                  } catch (error) { setQuizError(error.message); }
                  finally { setQuizBusy(false); }
                }}>{quizBusy ? "Submitting..." : "Submit answers"}</button> : <p className="review-status">Your score: <strong>{quizResult.score}/{quizResult.total}</strong> · {Math.round(quizResult.score / quizResult.total * 100)}%</p>}
                {quizError && <p className="error">{quizError}</p>}
              </>
            )}
          </div>
        )}
      </section>

      <section className="panel task-panel" id="task-workspace">
        <div className="eyebrow">THREE-AGENT COLLABORATION</div><h2>Run an educational task</h2>
        <p>Submit a topic and source text. The network discovers an active researcher, lesson designer and verifier, then records each stage.</p>
        <label htmlFor="topic">Learning topic</label><input id="topic" value={topic} onChange={(e) => setTopic(e.target.value)} />
        <label htmlFor="sourceText">Supplied learning material</label><textarea id="sourceText" rows="4" value={sourceText} onChange={(e) => setSourceText(e.target.value)} />
        <button className="primary-btn" onClick={runTask} disabled={busy || !topic.trim()}>{busy ? "Generating lecture notes..." : "Generate lecture notes with 3 agents"}</button>
        {taskError && <p className="error">{taskError}</p>}
        {taskResult && (
          <div className="task-result">
            <div className="result-heading">
              <strong>{taskResult.result.lesson.title}</strong>
              <span className={taskResult.status}>{taskResult.status.replace("_", " ")}</span>
            </div>
            <p>Agents: {Object.values(taskResult.assignedAgents).join(" · ")}</p>

            {taskResult.handoffs?.length > 0 && (
              <>
                <h4>Agent communication and handoffs</h4>
                <div className="event-list handoff-list">
                  {taskResult.handoffs.map((handoff) => (
                    <div className="event" key={handoff.id}>
                      <span className="event-dot" />
                      <div>
                        <strong>{handoff.fromAgentId} → {handoff.toAgentId === "human-operator" ? "Human reviewer" : handoff.toAgentId}</strong>
                        <small>{handoff.artifact}</small>
                        <small>{handoff.summary}</small>
                        <small>Status: {handoff.status.replaceAll("_", " ")}</small>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {taskResult.discovery && (
              <>
                <h4>Why these agents were selected</h4>
                <div className="match-list">
                  {Object.entries(taskResult.discovery).map(([role, item]) => (
                    <div className="match" key={role}>
                      <span>
                        <strong>{role.charAt(0).toUpperCase() + role.slice(1)} · {item.name}</strong>
                        <small>{item.reason}</small>
                        <small>Matched: {(item.matchedCapabilities || []).map((cap) => capabilityLabels[cap] || cap).join(", ")}</small>
                      </span>
                      <b>{item.score}/100</b>
                    </div>
                  ))}
                </div>
              </>
            )}

            <h4>Learning objectives</h4>
            <ul>
              {(taskResult.result.lesson.learningObjectives || []).map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>

            {taskResult.result.lesson.estimatedStudyTime && (
              <p><strong>Estimated study time:</strong> {taskResult.result.lesson.estimatedStudyTime}</p>
            )}

            <h4>Introduction</h4>
            <p>{taskResult.result.lesson.introduction}</p>

            <h4>Lecture notes</h4>
            {(taskResult.result.lesson.sections || []).map((section, index) => (
              <section className="note-section" key={index}>
                <h5>{index + 1}. {section.heading}</h5>
                <p>{section.explanation}</p>
                {section.keyPoints?.length > 0 && (
                  <ul>
                    {section.keyPoints.map((point, pointIndex) => (
                      <li key={pointIndex}>{point}</li>
                    ))}
                  </ul>
                )}
                {section.example && (
                  <p className="note-example"><strong>Example:</strong> {section.example}</p>
                )}
              </section>
            ))}

            {taskResult.result.lesson.keyTerms?.length > 0 && (
              <>
                <h4>Key terms</h4>
                <dl className="key-terms">
                  {taskResult.result.lesson.keyTerms.map((item, index) => (
                    <div key={index}>
                      <dt>{item.term}</dt>
                      <dd>{item.definition}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}

            {taskResult.result.lesson.workedExamples?.length > 0 && (
              <>
                <h4>Worked examples</h4>
                {taskResult.result.lesson.workedExamples.map((item, index) => (
                  <section className="note-section" key={index}>
                    <h5>{item.title}</h5>
                    <ol>
                      {(item.steps || []).map((step, stepIndex) => (
                        <li key={stepIndex}>{step}</li>
                      ))}
                    </ol>
                    <p><strong>Takeaway:</strong> {item.takeaway}</p>
                  </section>
                ))}
              </>
            )}

            {taskResult.result.lesson.summary?.length > 0 && (
              <>
                <h4>Summary</h4>
                <ul>
                  {taskResult.result.lesson.summary.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </>
            )}

            {taskResult.result.lesson.practiceQuestions?.length > 0 && (
              <>
                <h4>Revision questions and answers</h4>
                {taskResult.result.lesson.practiceQuestions.map((item, index) => (
                  <section className="note-section" key={index}>
                    <p><strong>{index + 1}. {item.question}</strong></p>
                    <p><strong>Answer:</strong> {item.answer}</p>
                    {item.explanation && <p>{item.explanation}</p>}
                  </section>
                ))}
              </>
            )}
            {taskResult.result.lesson.quizQuestions?.length > 0 ? (
              <div className="note-section">
                <h4>Multiple-choice assessment preview</h4>
                <p>{taskResult.result.lesson.quizQuestions.length} questions · four options per question. This is separate from the revision questions above.</p>
                {taskResult.result.lesson.quizQuestions.map((question, index) => (
                  <section className="note-section" key={index}>
                    <p><strong>{index + 1}. {question.question}</strong></p>
                    <ol type="A">{question.options.map((option, optionIndex) => <li key={optionIndex}>{option}</li>)}</ol>
                    <p><strong>Correct answer:</strong> {String.fromCharCode(65 + question.correctAnswerIndex)}</p>
                    <p>{question.explanation}</p>
                  </section>
                ))}
              </div>
            ) : (
              <div className="note-section"><h4>Multiple-choice assessment</h4><p>No quiz questions were returned. Do not approve or publish this lesson.</p></div>
            )}

            <h4>Multiple-choice quiz preview · Reviewer only</h4>
            {(taskResult.result.lesson.quizQuestions || []).length > 0 ? (
              (taskResult.result.lesson.quizQuestions || []).map((question, index) => (
                <section className="note-section" key={index}>
                  <p><strong>{index + 1}. {question.question}</strong></p>
                  <ol type="A">
                    {(question.options || []).map((option, optionIndex) => (
                      <li key={optionIndex}>
                        {option}{optionIndex === question.correctAnswerIndex ? " — Correct answer" : ""}
                      </li>
                    ))}
                  </ol>
                  {question.explanation && <p><strong>Explanation:</strong> {question.explanation}</p>}
                </section>
              ))
            ) : (
              <p className="review-status">No multiple-choice quiz is stored in this lesson. A new lesson must be generated after the quiz-generation update to create one.</p>
            )}

            {taskResult.result.lesson.studyTips?.length > 0 && (
              <>
                <h4>Study tips</h4>
                <ul>
                  {taskResult.result.lesson.studyTips.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </>
            )}

            <p className="evidence-note">
              <strong>Source note:</strong> {taskResult.result.lesson.evidenceNote}
            </p>

            <h4>Verification</h4>
            <p>
              <strong>{taskResult.result.verification.counts?.uniqueClaimsFlagged ?? taskResult.result.verification.issues?.length ?? 0}</strong> unique claims flagged ·{" "}
              <strong>{taskResult.result.verification.counts?.programmaticSafeguardsTriggered ?? taskResult.result.verification.programmaticChecks?.flagsRaised ?? 0}</strong> programmatic safeguards triggered ·{" "}
              <strong>{taskResult.result.verification.counts?.aiReportedEvidencePoints ?? taskResult.result.verification.checkedEvidenceCount ?? "Not reported"}</strong> AI-reported evidence points.
            </p>

            {taskResult.result.verification.claimChecks?.length > 0 && (
              <>
                <h4>Claim-level evidence audit</h4>
                <p>
                  <strong>{taskResult.result.verification.counts?.exactSourceMatches ?? 0}</strong> exact source quotations verified ·{" "}
                  <strong>{taskResult.result.verification.counts?.claimsWithoutVerifiedQuote ?? 0}</strong> claims without a verified quotation.
                </p>
                <ul className="verification-issues">
                  {taskResult.result.verification.claimChecks.map((item, index) => (
                    <li key={index}>
                      <strong>{item.claim}</strong>
                      <span>{item.explanation}</span>
                      <small>Assessment: {item.assessment?.replaceAll("_", " ")} · {item.evidenceStatus?.replaceAll("_", " ")}</small>
                      {item.evidenceQuote && <blockquote className="evidence-quote">“{item.evidenceQuote}”</blockquote>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {taskResult.result.verification.issues?.length > 0 && (
              <ul className="verification-issues">
                {taskResult.result.verification.issues.map((issue, index) => (
                  <li key={index}>
                    <strong>{typeof issue === "string" ? issue : issue.claim}</strong>
                    {typeof issue === "object" && (
                      <>
                        <span>{issue.reason}</span>
                        <small>Detected by: {(issue.detectionSources || ["AI review"]).join(" + ")}</small>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <small>{(taskResult.result.verification.limitations || []).join(" ")}</small>

            <section className="human-review">
              <h4>Human review and approval</h4>
              <p>AI verification: <strong>{taskResult.result.verification.status.replaceAll("_", " ")}</strong>. Human approval is required before publication; approval alone does not publish the lesson.</p>
              {taskResult.review && (
                <p className="review-status">Decision: <strong>{taskResult.review.status.replaceAll("_", " ")}</strong> · {taskResult.review.reviewedAt}</p>
              )}
              {["awaiting_human_review", "revision_requested"].includes(taskResult.status) ? (
                <>
                  <label htmlFor="reviewNote">Reviewer note (required for rejection or revision)</label>
                  <textarea id="reviewNote" rows="3" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Explain what should be corrected or why the lesson is rejected." />
                  <div className="review-actions">
                    <button className="primary-btn" onClick={() => submitHumanReview("approve")} disabled={reviewBusy}>Approve lesson</button>
                    <button className="control-btn" onClick={() => submitHumanReview("request_revision")} disabled={reviewBusy || !reviewNote.trim()}>Request revision</button>
                    <button className="control-btn" onClick={() => submitHumanReview("reject")} disabled={reviewBusy || !reviewNote.trim()}>Reject lesson</button>
                  </div>
                </>
              ) : (
                <p>This task has a recorded human decision. Its history remains attached to the task.</p>
              )}
              {taskResult.status === "approved" && (
                <button className="primary-btn" onClick={publishLesson} disabled={reviewBusy}>
                  {reviewBusy ? "Publishing lesson..." : "Publish lesson"}
                </button>
              )}
              {taskResult.status === "published" && (
                <p className="review-status">Published publicly on {taskResult.publication?.publishedAt ? new Date(taskResult.publication.publishedAt).toLocaleString() : "recorded date unavailable"}.</p>
              )}
              {taskResult.status === "revision_requested" && (
                <button className="primary-btn" onClick={runRevision} disabled={reviewBusy}>
                  {reviewBusy ? "Sending feedback to agents..." : "Send feedback to agents and revise"}
                </button>
              )}
              {taskResult.parentTaskId && (
                <p className="review-status">Revision of task: {taskResult.parentTaskId}</p>
              )}
              {taskResult.reviewHistory?.length > 0 && (
                <div className="review-history">
                  <strong>Decision history</strong>
                  {taskResult.reviewHistory.map((item) => (
                    <p key={item.id}>{item.status.replaceAll("_", " ")} · {item.reviewedAt}{item.note ? ` — ${item.note}` : ""}</p>
                  ))}
                </div>
              )}
            </section>

          </div>
        )}
      </section>

      <section className="panel security-panel">
        <div className="eyebrow">RED-TEAM VALIDATION</div><h2>Security attack simulations</h2>
        <p>Run reproducible demonstrations against the three challenge threats. These are controlled local tests using synthetic demo data.</p>
        <button className="primary-btn" onClick={runSecurityDemo} disabled={securityBusy}><ShieldCheck size={16}/>{securityBusy ? "Running tests..." : "Run security demonstrations"}</button>
        {securityResults.length > 0 && <div className="security-results">{securityResults.map((item) => <div className="security-result" key={item.attack}><span className={item.passed ? "test-pass" : "test-fail"}>{item.passed ? "DEFENDED" : "CHECK"}</span><div><strong>{item.attack}</strong><small>{item.outcome}</small><small>{item.detail}</small><small>Attacker: {Array.isArray(item.attemptedBy) ? item.attemptedBy.join(", ") : item.attemptedBy}</small><small>Reputation change: {item.reputationChange > 0 ? "+" : ""}{item.reputationChange}</small></div></div>)}</div>}
      </section>

      <section className="two-col">
        <article className="panel">
          <div className="eyebrow">AUTONOMOUS DISCOVERY</div><h2>Find a collaborator</h2><p>Search the registry by required capabilities. The network ranks active agents by capability match and reputation.</p>
          <label htmlFor="capabilities">Required capabilities (comma-separated)</label>
          <input id="capabilities" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="primary-btn" onClick={discover} disabled={busy}><Search size={16}/>{busy ? "Searching..." : "Discover agents"}</button>
          {matches.length > 0 && <div className="match-list">{matches.map((agent) => <div className="match" key={agent.id}><span><strong>{agent.name}</strong><small>{agent.matchedCapabilities.join(", ")}</small></span><b>{agent.reputation} trust</b></div>)}</div>}
        </article>
        <article className="panel">
          <div className="eyebrow">AUDIT TRAIL</div><h2>Network activity</h2><p>Human actions and network events will appear here as the system runs.</p>
          <div className="event-list">{events.length === 0 ? <div className="empty">No events yet. Agent activity will be recorded here.</div> : events.slice(0, 6).map((event) => <div className="event" key={event.id}><span className="event-dot"/><div><strong>{event.message}</strong><small>{new Date(event.createdAt).toLocaleString()}</small></div></div>)}</div>
        </article>
      </section>
      <footer>EduMesh AI <span>·</span> Hackathon prototype <span>·</span> AI-assisted, human-reviewed learning</footer>
    </main>
  );
}
