// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTask } from "../appHelpers";
import { TodayModal } from "../components/TodayModal";
import type { RecurrenceRecord, Task } from "../types";

const original = "2026-12-07";
const destination = "2026-12-08";
const otherRecord: RecurrenceRecord = { date: "2026-12-14", status: "skipped", timestamp: `${original}T00:00:00Z` };
const movedRecord: RecurrenceRecord = {
  date: original, status: "moved", movedTo: destination, actualDate: destination,
  moveReason: "日程変更", memo: "今回の対応メモ", timestamp: `${original}T00:00:00Z`,
};
const noop = () => {};
const updated = vi.fn();

function Harness({ startDate = original, records = [otherRecord], finalizedAt = "" }: { startDate?: string; records?: RecurrenceRecord[]; finalizedAt?: string }) {
  const [date, setDate] = useState(startDate);
  const [task, setTask] = useState<Task>(() => ({
    ...createTask(), id: "recurring", title: "週次の確認", status: "recurring",
    recurrence: { frequency: "weekly", weekday: 1, startDate: original },
    recurrenceMemoTemplate: "対応メモの雛形", recurrenceRecords: records,
  }));
  return <TodayModal workspaceMode="work" tasks={[task]} habits={[]} projects={[]} tags={[]} inboxItems={[]}
    todayOrder={[]} onTodayOrder={noop} onHabitsChange={noop} onOpenInbox={noop} onReviewInbox={noop}
    activity={[]} periods={[]} date={date} note="" finalizedAt={finalizedAt} onDate={setDate} onNote={noop}
    onFinalize={noop} onUnfinalize={noop} onCancelCompletion={noop} onStartTimer={() => true}
    onUpdateTask={(id, changes, history) => { updated(id, changes, history); setTask((current) => ({ ...current, ...changes })); }}
    onSelect={noop} onOpenDocuments={noop} onClose={noop} />;
}

const moveDialog = () => screen.getByRole("dialog", { name: "定期タスクを別日に移動" });
const detail = () => screen.getByRole("dialog", { name: "定期タスクの詳細" });
const restoreLabel = `元の日付へ戻す（${original}）`;
function chooseDate(label: string, date: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  const calendar = screen.getByRole("dialog", { name: `${label}のカレンダー` });
  fireEvent.click(within(calendar).getByTitle(date));
}

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
  });
  updated.mockClear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("定期タスクの移動を元に戻す", () => {
  it("別日に移動した回を、移動先からカレンダーで元の日付に戻せる", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "別日に対応" }));
    expect(within(moveDialog()).queryByRole("button", { name: restoreLabel })).toBeNull();
    fireEvent.click(within(moveDialog()).getByRole("button", { name: "この日に移動" }));
    expect(screen.queryByRole("button", { name: "週次の確認" })).toBeNull();
    chooseDate("今日のページの日付", destination);
    fireEvent.click(screen.getByRole("button", { name: "別日に対応" }));
    chooseDate("定期タスクの移動先", original);
    fireEvent.click(within(moveDialog()).getByRole("button", { name: "この日に移動" }));
    expect(screen.queryByRole("button", { name: "週次の確認" })).toBeNull();
    chooseDate("今日のページの日付", original);
    expect(screen.getByRole("button", { name: "週次の確認" })).toBeTruthy();
  });

  it("移動ダイアログのボタンで以前の移動を取り消せる", () => {
    render(<Harness startDate={destination} records={[movedRecord, otherRecord]} />);
    fireEvent.click(screen.getByRole("button", { name: "別日に対応" }));
    fireEvent.click(within(moveDialog()).getByRole("button", { name: restoreLabel }));
    expect(screen.queryByRole("button", { name: "週次の確認" })).toBeNull();
    expect(updated).toHaveBeenCalledWith("recurring", { recurrenceRecords: [otherRecord, {
      date: original, status: "pending", memo: movedRecord.memo, timestamp: expect.any(String),
    }] }, expect.stringContaining(`元の日付（${original}）`));
  });

  it.each([
    ["ボタン", () => fireEvent.click(within(detail()).getByRole("button", { name: restoreLabel }))],
    ["日付選択", () => chooseDate("定期タスクの対象日", original)],
  ])("対応順の詳細で%sから戻すとき、編集中のメモを保持する", (_method, restore) => {
    localStorage.setItem("chatTaskTodayView", "order");
    render(<Harness startDate={destination} records={[movedRecord, otherRecord]} />);
    const row = document.querySelector<HTMLElement>(".execution-focus-group .execution-unit-list > li")!;
    fireEvent.click(within(row).getByRole("button", { name: "詳細" }));
    fireEvent.change(within(detail()).getByRole("textbox", { name: "この日の対応メモ" }), { target: { value: "修正したメモ" } });
    restore();
    expect(screen.queryByRole("dialog", { name: "定期タスクの詳細" })).toBeNull();
    chooseDate("今日のページの日付", original);
    expect(screen.getByText("修正したメモ")).toBeTruthy();
  });

  it("確定済みのページからは日付を変更できない", () => {
    render(<Harness startDate={destination} records={[movedRecord]} finalizedAt={`${destination}T18:00:00Z`} />);
    fireEvent.click(screen.getByRole("button", { name: "詳細" }));
    expect(within(detail()).queryByRole("button", { name: restoreLabel })).toBeNull();
    expect(within(detail()).getByRole<HTMLButtonElement>("button", { name: "定期タスクの対象日" }).disabled).toBe(true);
    expect(updated).not.toHaveBeenCalled();
  });
});
