import { htmlToMarkdown, validateEditorImageFile } from "../utils/exportMarkdown";

describe("Phase 6 — Rich Text Export & Image Validation (F41–F46)", () => {
  test("F46: htmlToMarkdown converts headings, formatting, tasks, links, code, and tables cleanly", () => {
    const sampleHtml = `
      <h1>Architecture Spec</h1>
      <p>Hello <strong>world</strong>, <em>fast</em> and <s>old</s> with <a href="https://codraft.dev">CoDraft</a>.</p>
      <ul data-type="taskList">
        <li data-type="taskItem" data-checked="true"><p>Ship editor</p></li>
        <li data-type="taskItem" data-checked="false"><p>Add comments</p></li>
      </ul>
      <ul><li><p>Bullet one</p></li></ul>
      <pre><code>const x = 1;</code></pre>
      <table><tr><th>Col A</th><th>Col B</th></tr><tr><td>1</td><td>2</td></tr></table>
    `;

    const md = htmlToMarkdown(sampleHtml);
    expect(md).toContain("# Architecture Spec");
    expect(md).toContain("**world**");
    expect(md).toContain("*fast*");
    expect(md).toContain("~~old~~");
    expect(md).toContain("[CoDraft](https://codraft.dev)");
    expect(md).toContain("- [x] Ship editor");
    expect(md).toContain("- [ ] Add comments");
    expect(md).toContain("- Bullet one");
    expect(md).toContain("```\nconst x = 1;\n```");
    expect(md).toContain("| Col A | Col B |");
    expect(md).toContain("| --- | --- |");
    expect(md).toContain("| 1 | 2 |");
  });

  test("F45: validateEditorImageFile enforces MIME types and 5MB cap", () => {
    expect(validateEditorImageFile(null)).toBeTruthy();
    expect(validateEditorImageFile({ type: "image/svg+xml", size: 500 })).toBeTruthy();
    expect(validateEditorImageFile({ type: "image/png", size: 6 * 1024 * 1024 })).toBeTruthy();
    expect(validateEditorImageFile({ type: "image/png", size: 1024 })).toBeNull();
    expect(validateEditorImageFile({ type: "image/gif", size: 1024 })).toBeNull();
  });
});
