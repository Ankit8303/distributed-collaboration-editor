import React from "react";
import "@testing-library/jest-dom";
import { render, screen, act, fireEvent } from "@testing-library/react";
import Collaborators, { formatTypingLabel } from "../components/collaborators";

function createMockProvider(initialStates, clientID = 1) {
  const listeners = new Set();
  let states = new Map(initialStates);

  return {
    awareness: {
      clientID,
      getStates: () => states,
      on: (event, cb) => {
        if (event === "change") listeners.add(cb);
      },
      off: (event, cb) => {
        if (event === "change") listeners.delete(cb);
      },
      __setStates: (nextEntries) => {
        states = new Map(nextEntries);
        listeners.forEach((cb) => cb());
      },
    },
  };
}

describe("Phase 3 — Live Typing Indicators (F22)", () => {
  test("formatTypingLabel formats 1, 2, and 3+ active typers", () => {
    expect(formatTypingLabel([])).toBe("");
    expect(formatTypingLabel(["Bob"])).toBe("Bob is typing…");
    expect(formatTypingLabel(["Bob", "Cara"])).toBe("Bob and Cara are typing…");
    expect(formatTypingLabel(["Bob", "Cara", "Dan"])).toBe("3 collaborators are typing…");
  });

  test("Collaborators renders remote typing status and ignores local typing state", () => {
    const provider = createMockProvider(
      [
        [1, { user: { name: "Alice", color: "#059669" }, typing: { isTyping: true, lastTypedAt: Date.now() } }],
        [2, { user: { name: "Bob", color: "#2563eb" }, typing: { isTyping: false } }],
      ],
      1
    );

    render(<Collaborators provider={provider} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    act(() => {
      provider.awareness.__setStates([
        [1, { user: { name: "Alice", color: "#059669" }, typing: { isTyping: true, lastTypedAt: Date.now() } }],
        [2, { user: { name: "Bob", color: "#2563eb" }, typing: { isTyping: true, lastTypedAt: Date.now() } }],
      ]);
    });

    expect(screen.getByRole("status")).toHaveTextContent("Bob is typing…");

    act(() => {
      provider.awareness.__setStates([
        [1, { user: { name: "Alice", color: "#059669" }, typing: { isTyping: false } }],
        [2, { user: { name: "Bob", color: "#2563eb" }, typing: { isTyping: false } }],
      ]);
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  test("Collaborators renders multi-word initials cleanly and allows inline self rename", () => {
    const provider = createMockProvider(
      [
        [1, { user: { name: "Cobalt Fox", color: "#1d4ed8" } }],
        [2, { user: { name: "Amber Owl", color: "#b45309" } }],
      ],
      1
    );
    const onRenameSelf = jest.fn();

    render(<Collaborators provider={provider} onRenameSelf={onRenameSelf} />);
    expect(screen.getByText("CF")).toBeInTheDocument();
    expect(screen.getByText("AO")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /change your display name/i }));
    const input = screen.getByRole("textbox", { name: /your display name/i });
    fireEvent.change(input, { target: { value: "Ankit" } });
    fireEvent.submit(input.closest("form"));

    expect(onRenameSelf).toHaveBeenCalledWith("Ankit");
  });

  test("Collaborators lets clicking a remote peer toggle Follow-Peer Cursor mode", () => {
    const provider = createMockProvider(
      [
        [1, { user: { name: "Alice", color: "#0f766e" } }],
        [2, { user: { name: "Bob", color: "#2563eb" } }],
      ],
      1
    );
    const onToggleFollowPeer = jest.fn();

    render(
      <Collaborators
        provider={provider}
        followedClientId={2}
        onToggleFollowPeer={onToggleFollowPeer}
      />
    );

    const stopFollowBtn = screen.getByRole("button", { name: /stop following bob/i });
    expect(stopFollowBtn).toHaveAttribute("aria-pressed", "true");
    expect(stopFollowBtn).toHaveClass("collab-avatar-following");

    fireEvent.click(stopFollowBtn);
    expect(onToggleFollowPeer).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: 2, name: "Bob", isLocal: false })
    );
  });
});
