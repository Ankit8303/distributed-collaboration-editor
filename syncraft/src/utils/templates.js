export const DOCUMENT_TEMPLATES = [
  {
    id: "blank",
    name: "Blank Document",
    category: "General",
    description: "Start fresh with an empty collaborative canvas.",
    defaultTitle: "Untitled Document",
    html: "",
  },
  {
    id: "meeting-notes",
    name: "Meeting Notes",
    category: "Team",
    description: "Structured agenda, attendees, discussion notes, and action items.",
    defaultTitle: "Meeting Notes",
    html: `
      <h1>Meeting Notes</h1>
      <p><strong>Date:</strong> ${new Date().toLocaleDateString()} &nbsp;|&nbsp; <strong>Facilitator:</strong> @owner</p>
      <h2>Attendees</h2>
      <ul><li><p>Add team members here</p></li></ul>
      <h2>Agenda</h2>
      <ol>
        <li><p>Review updates &amp; blockers</p></li>
        <li><p>Key decisions needed today</p></li>
      </ol>
      <h2>Discussion Notes</h2>
      <p>Capture key points, trade-offs, and shared links below.</p>
      <h2>Action Items</h2>
      <ul data-type="taskList">
        <li data-type="taskItem" data-checked="false"><p>Follow up on open engineering tasks</p></li>
        <li data-type="taskItem" data-checked="false"><p>Share summary with stakeholders</p></li>
      </ul>
    `.trim(),
  },
  {
    id: "project-docs",
    name: "Project Documentation",
    category: "Engineering",
    description: "Overview, goals, architecture notes, milestones, and risks.",
    defaultTitle: "Project Documentation",
    html: `
      <h1>Project Documentation</h1>
      <h2>Overview</h2>
      <p>Summarize the problem statement, target users, and expected outcome.</p>
      <h2>Objectives &amp; Scope</h2>
      <ul>
        <li><p>Primary goal 1</p></li>
        <li><p>Non-goals / out-of-scope boundaries</p></li>
      </ul>
      <h2>System Architecture</h2>
      <p>Outline key modules, APIs, database tables, and external integrations.</p>
      <h2>Milestones &amp; Risks</h2>
      <p>Document target delivery dates, dependencies, and mitigation steps.</p>
    `.trim(),
  },
  {
    id: "research-notes",
    name: "Research Notes",
    category: "Discovery",
    description: "Research question, methodology, key sources, and takeaways.",
    defaultTitle: "Research Notes",
    html: `
      <h1>Research Notes</h1>
      <h2>Research Question</h2>
      <p>What hypothesis or topic are we investigating?</p>
      <h2>Key Sources &amp; References</h2>
      <ul>
        <li><p>Source 1 — summary &amp; link</p></li>
        <li><p>Source 2 — summary &amp; link</p></li>
      </ul>
      <h2>Findings &amp; Observations</h2>
      <blockquote><p>Add notable quotes, metrics, or user interview insights here.</p></blockquote>
      <h2>Next Questions</h2>
      <p>List open questions to validate in the next iteration.</p>
    `.trim(),
  },
  {
    id: "daily-journal",
    name: "Daily Journal",
    category: "Personal",
    description: "Daily priorities, progress log, learnings, and tomorrow's focus.",
    defaultTitle: "Daily Journal",
    html: `
      <h1>Daily Journal — ${new Date().toLocaleDateString()}</h1>
      <h2>Top Priorities</h2>
      <ul data-type="taskList">
        <li data-type="taskItem" data-checked="false"><p>Most important task for today</p></li>
        <li data-type="taskItem" data-checked="false"><p>Secondary focus item</p></li>
      </ul>
      <h2>Progress &amp; Notes</h2>
      <p>What shipped today? Any unexpected learnings or wins?</p>
      <h2>Tomorrow's Focus</h2>
      <p>Carry-over items and first thing to tackle tomorrow morning.</p>
    `.trim(),
  },
];

export function getTemplateById(templateId) {
  return (
    DOCUMENT_TEMPLATES.find((tpl) => tpl.id === templateId) ||
    DOCUMENT_TEMPLATES[0]
  );
}
