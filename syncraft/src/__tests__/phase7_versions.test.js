import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import VersionHistoryModal, { shouldCreateAutoSnapshot } from "../components/VersionHistoryModal";

describe("Phase 7 — Version Author, Restore Safety & Auto Snapshots (F47, F48, F50)", () => {
  test("F50: shouldCreateAutoSnapshot detects meaningful edits and skips blank or unchanged text", () => {
    expect(shouldCreateAutoSnapshot("", "")).toBe(false);
    expect(shouldCreateAutoSnapshot("hello", "  hello  ")).toBe(false);
    expect(shouldCreateAutoSnapshot("hello", "hello world")).toBe(true);
  });

  test("F47 & F48: VersionHistoryModal displays version author and requires restore confirmation", () => {
    const onRestore = jest.fn();
    render(
      <VersionHistoryModal
        versions={[
          {
            id: "v-1",
            created_at: "2026-11-26T05:00:00Z",
            version_name: "Before restore",
            is_auto_save: true,
            author_email: "alice@example.com",
          },
        ]}
        isLoading={false}
        onRestore={onRestore}
        onPreview={jest.fn()}
        currentText="Draft"
        onClose={jest.fn()}
      />
    );

    expect(screen.getByText(/by alice@example\.com/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^restore$/i }));
    expect(onRestore).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /confirm\?/i }));
    expect(onRestore).toHaveBeenCalledWith("v-1");
  });
});
