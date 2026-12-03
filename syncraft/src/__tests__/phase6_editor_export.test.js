import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { htmlToMarkdown, validateEditorImageFile } from "../utils/exportMarkdown";
import FindReplaceBar, { findMatchesInDoc } from "../components/FindReplaceBar";
import DocumentOutline, { extractHeadings, findActiveHeadingPos } from "../components/DocumentOutline";
import PeerChatPanel, { isOwnChatMessage } from "../components/PeerChatPanel";
import { getTabCollaboratorIdentity, updateTabCollaboratorIdentity } from "../components/local_user";
import EditorStatusBar, { formatSaveStatusLabel } from "../components/EditorStatusBar";

if (typeof global.crypto === "undefined") {
  global.crypto = require("crypto").webcrypto;
}
const Y = require("yjs");

describe("Phase 6 — Rich Text Export, Find & Replace & Image Validation (F41–F46)", () => {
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

  test("findMatchesInDoc and FindReplaceBar count matches and support Replace All", () => {
    const fakeDoc = {
      descendants(cb) {
        cb({ isText: true, text: "Hello world, hello CoDraft!" }, 1);
      },
    };

    expect(findMatchesInDoc(fakeDoc, "hello", false)).toEqual([
      { from: 1, to: 6 },
      { from: 14, to: 19 },
    ]);
    expect(findMatchesInDoc(fakeDoc, "hello", true)).toEqual([{ from: 14, to: 19 }]);

    const insertOps = [];
    const dispatch = jest.fn();
    const fakeEditor = {
      state: {
        doc: fakeDoc,
        tr: {
          insertText: (text, from, to) => insertOps.push({ text, from, to }),
        },
      },
      view: { dispatch },
      on: jest.fn(),
      off: jest.fn(),
      chain: () => ({
        setTextSelection: () => ({
          scrollIntoView: () => ({ run: jest.fn() }),
        }),
        focus: () => ({
          setTextSelection: () => ({
            scrollIntoView: () => ({ run: jest.fn() }),
          }),
          insertContentAt: () => ({ run: jest.fn() }),
        }),
      }),
    };

    render(<FindReplaceBar isOpen={true} onClose={jest.fn()} editor={fakeEditor} canEdit={true} />);

    fireEvent.change(screen.getByLabelText(/find in document/i), { target: { value: "hello" } });
    expect(screen.getByText("1/2")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/replace with/i), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: /replace all/i }));

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(insertOps).toEqual([
      { text: "Hi", from: 14, to: 19 },
      { text: "Hi", from: 1, to: 6 },
    ]);
  });

  test("DocumentOutline extracts H1-H3 headings, tracks active heading, and jumps on click", () => {
    const fakeDoc = {
      content: { size: 120 },
      descendants(cb) {
        cb({ type: { name: "heading" }, attrs: { level: 1 }, textContent: "Intro" }, 2);
        cb({ type: { name: "paragraph" }, textContent: "Body" }, 20);
        cb({ type: { name: "heading" }, attrs: { level: 2 }, textContent: "Architecture" }, 45);
        cb({ type: { name: "heading" }, attrs: { level: 4 }, textContent: "Ignored H4" }, 80);
      },
    };

    const headings = extractHeadings(fakeDoc);
    expect(headings).toHaveLength(2);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Intro"],
      [2, "Architecture"],
    ]);
    expect(findActiveHeadingPos(headings, 60)).toBe(45);

    const onJumpToHeading = jest.fn();
    const fakeEditor = {
      state: { doc: fakeDoc, selection: { from: 50 } },
      on: jest.fn(),
      off: jest.fn(),
    };

    render(
      <DocumentOutline
        isOpen={true}
        onClose={jest.fn()}
        editor={fakeEditor}
        onJumpToHeading={onJumpToHeading}
      />
    );

    const archBtn = screen.getByRole("button", { name: "Architecture" });
    expect(archBtn).toHaveClass("active");
    fireEvent.click(screen.getByRole("button", { name: "Intro" }));
    expect(onJumpToHeading).toHaveBeenCalledWith(expect.objectContaining({ pos: 2, text: "Intro" }));
  });

  test("PeerChatPanel sends messages via Y.Array and syncs live across two Y.Docs", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const syncDocs = () => {
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
    };

    render(
      <PeerChatPanel
        isOpen={true}
        onClose={jest.fn()}
        ydoc={docA}
        senderName="Alice"
        senderColor="#0f766e"
        senderId="alice-1"
      />
    );

    const input = screen.getByRole("textbox", { name: /^chat message$/i });
    fireEvent.change(input, { target: { value: "Let us review section 2" } });
    fireEvent.click(screen.getByRole("button", { name: /send chat message/i }));

    expect(screen.getByText("Let us review section 2")).toBeInTheDocument();
    syncDocs();

    const syncedMessages = docB.getArray("codraft-peer-chat").toArray();
    expect(syncedMessages).toHaveLength(1);
    expect(syncedMessages[0]).toMatchObject({
      senderName: "Alice",
      text: "Let us review section 2",
    });
  });

  test("PeerChatPanel distinguishes same-browser tabs via senderTabId and supports @mention keyboard + Escape", () => {
    const doc = new Y.Doc();
    doc.getArray("codraft-peer-chat").push([
      {
        id: "m-other",
        senderId: "shared-user-1",
        senderTabId: "tab-other",
        senderName: "Amber Fox",
        text: "Hey from tab 2",
        createdAt: new Date().toISOString(),
      },
      {
        id: "m-mine",
        senderId: "shared-user-1",
        senderTabId: "tab-mine",
        senderName: "Azure Bear",
        text: "Reply from tab 1",
        createdAt: new Date().toISOString(),
      },
    ]);

    expect(isOwnChatMessage({ senderId: "shared-user-1", senderTabId: "tab-other" }, "shared-user-1", "tab-mine")).toBe(false);
    expect(isOwnChatMessage({ senderId: "shared-user-1", senderTabId: "tab-mine" }, "shared-user-1", "tab-mine")).toBe(true);
    expect(isOwnChatMessage({ senderId: "shared-user-1" }, "shared-user-1", null)).toBe(true);

    const onClose = jest.fn();
    render(
      <PeerChatPanel
        isOpen={true}
        onClose={onClose}
        ydoc={doc}
        senderName="Azure Bear"
        senderId="shared-user-1"
        senderTabId="tab-mine"
        mentionCandidates={[
          { id: "p1", label: "Amber Fox" },
          { id: "p2", label: "everyone", isBroadcast: true },
        ]}
      />
    );

    expect(screen.getByText("Amber Fox")).toBeInTheDocument();
    expect(screen.queryByText("Amber Fox (You)")).not.toBeInTheDocument();
    expect(screen.getByText("Azure Bear (You)")).toBeInTheDocument();

    const input = screen.getByRole("textbox", { name: /^chat message$/i });
    fireEvent.change(input, { target: { value: "hi @a" } });
    expect(screen.getByRole("listbox", { name: /chat mention suggestions/i })).toBeInTheDocument();

    // Pressing Enter while mention menu is open inserts the mention instead of sending partial "@a"
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("hi @Amber Fox ");
    expect(doc.getArray("codraft-peer-chat").length).toBe(2);

    // Opening mention list again: first Escape dismisses mentions, second Escape closes panel
    fireEvent.change(input, { target: { value: "hi @e" } });
    expect(screen.getByRole("listbox", { name: /chat mention suggestions/i })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("listbox", { name: /chat mention suggestions/i })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("getTabCollaboratorIdentity generates and preserves tabId across renames", () => {
    sessionStorage.clear();
    const initial = getTabCollaboratorIdentity({ docId: "doc-tab-test", isCollabLink: true });
    expect(initial.tabId).toBeTruthy();

    updateTabCollaboratorIdentity("doc-tab-test", { name: "Renamed Peer", color: "#0f766e" });
    const afterRename = getTabCollaboratorIdentity({ docId: "doc-tab-test", isCollabLink: true });
    expect(afterRename.name).toBe("Renamed Peer");
    expect(afterRename.tabId).toBe(initial.tabId);
  });

  test("EditorStatusBar formats auto-save states and triggers retry on failure", () => {
    const now = Date.now();
    expect(formatSaveStatusLabel("saving", null, now)).toBe("Saving…");
    expect(formatSaveStatusLabel("saved", now - 5000, now)).toBe("Saved just now");
    expect(formatSaveStatusLabel("saved", now - 90000, now)).toBe("Saved 1m ago");

    const onRetrySave = jest.fn();
    render(
      <EditorStatusBar
        words={12}
        chars={70}
        isLiveSynced={true}
        saveStatus="error"
        onRetrySave={onRetrySave}
      />
    );

    const retryBtn = screen.getByRole("button", { name: /retry/i });
    fireEvent.click(retryBtn);
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });
});
