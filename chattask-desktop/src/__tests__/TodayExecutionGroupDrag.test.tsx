// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTask } from "../appHelpers";
import { TodayModal } from "../components/TodayModal";
import { readExecutionGroups, saveExecutionGroups } from "../components/todayExecutionGroups";

const date = "2026-10-15";
const noop = () => {};
const tasks = Array.from({ length: 4 }, (_, index) => ({
  ...createTask(), id: `task${index}`, title: `作業${index}`,
  plannedRanges: [{ id: `range${index}`, startDate: date, endDate: date }],
}));
const keys = tasks.map((_, index) => `task${index}:range${index}`);
const orderChange = vi.fn();

function Harness({ finalizedAt = "", workItems = tasks, initialOrder = keys }: { finalizedAt?: string; workItems?: typeof tasks; initialOrder?: string[] }) {
  const [todayOrder, setTodayOrder] = useState(initialOrder);
  return <TodayModal workspaceMode="work" tasks={workItems} habits={[]} projects={[]} tags={[]} inboxItems={[]}
    todayOrder={todayOrder} onTodayOrder={(order) => { orderChange(order); setTodayOrder(order); }}
    onHabitsChange={noop} onOpenInbox={noop} onReviewInbox={noop} activity={[]} periods={[]} date={date}
    note="" finalizedAt={finalizedAt} onDate={noop} onNote={noop} onFinalize={noop} onUnfinalize={noop}
    onUpdateTask={noop} onCancelCompletion={noop} onStartTimer={() => true} onSelect={noop}
    onOpenDocuments={noop} onClose={noop} />;
}

const members = () => [...document.querySelectorAll<HTMLElement>(".execution-group-member")];
const titles = () => members().map((row) => row.querySelector(".execution-order-main strong")?.textContent);
const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: "", dropEffect: "" });

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
  });
  localStorage.setItem("chatTaskTodayView", "order");
  saveExecutionGroups(date, [{ id: "first", name: "最初", itemKeys: keys.slice(0, 3) }]);
  orderChange.mockClear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("今日のグループ内ドラッグ", () => {
  it("グループ内の離れた位置へ並べ替え、再表示後も順番を保つ", () => {
    const view = render(<Harness />);
    expect(titles()).toEqual(["作業0", "作業1", "作業2"]);
    const transfer = dataTransfer();
    fireEvent.dragStart(members()[0], { dataTransfer: transfer });
    fireEvent.dragOver(members()[2], { dataTransfer: transfer });
    expect(members()[2].className).toContain("is-drop-target");
    fireEvent.drop(members()[2], { dataTransfer: transfer });
    expect(titles()).toEqual(["作業1", "作業2", "作業0"]);
    expect(orderChange).toHaveBeenLastCalledWith([keys[1], keys[2], keys[0], keys[3]]);
    expect(readExecutionGroups(date)[0].itemKeys).toEqual([keys[1], keys[2], keys[0]]);
    view.unmount();
    render(<Harness />);
    expect(titles()).toEqual(["作業1", "作業2", "作業0"]);
  });

  it("確定済みの日はグループ内の作業をドラッグできない", () => {
    render(<Harness finalizedAt={`${date}T18:00:00Z`} />);
    expect(members().every((row) => row.getAttribute("draggable") === "false")).toBe(true);
    expect(screen.getByRole("button", { name: "＋ 作業グループを作成" }).hasAttribute("disabled")).toBe(true);
  });

  it("別グループへの作業ドロップは無効にし、グループ全体のドラッグは維持する", () => {
    saveExecutionGroups(date, [
      { id: "first", name: "最初", itemKeys: keys.slice(0, 2) },
      { id: "second", name: "次", itemKeys: keys.slice(2) },
    ]);
    render(<Harness />);
    const groups = document.querySelectorAll<HTMLElement>(".execution-work-group");
    fireEvent.click(groups[1].querySelector(".execution-group-toggle")!);
    const transfer = dataTransfer();
    fireEvent.dragStart(members()[0], { dataTransfer: transfer });
    fireEvent.dragOver(members()[2], { dataTransfer: transfer });
    fireEvent.drop(members()[2], { dataTransfer: transfer });
    expect(orderChange).not.toHaveBeenCalled();
    expect(readExecutionGroups(date).map((group) => group.itemKeys)).toEqual([keys.slice(0, 2), keys.slice(2)]);
    fireEvent.dragStart(groups[0], { dataTransfer: transfer });
    fireEvent.dragOver(groups[1], { dataTransfer: transfer });
    fireEvent.drop(groups[1], { dataTransfer: transfer });
    expect(orderChange).toHaveBeenLastCalledWith([keys[2], keys[3], keys[0], keys[1]]);
  });
});

describe("今日の作業グループ編集", () => {
  it("名前だけを変更し、作業と順番を保ったまま再表示できる", () => {
    const view = render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    expect(screen.getByRole("dialog", { name: "作業グループを編集" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /作業0/ }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /作業3/ }).checked).toBe(false);
    fireEvent.change(screen.getByRole("textbox", { name: "グループ名" }), { target: { value: "  新しいグループ  " } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "グループ名" }), { key: "Enter" });
    expect(readExecutionGroups(date)[0].name).toBe("最初");
    fireEvent.click(screen.getByRole("button", { name: "変更を保存" }));
    expect(readExecutionGroups(date)[0]).toEqual({ id: "first", name: "新しいグループ", itemKeys: keys.slice(0, 3) });
    expect(orderChange).not.toHaveBeenCalled();
    view.unmount();
    render(<Harness />);
    expect(screen.getByRole("button", { name: "新しいグループを編集" })).toBeTruthy();
    expect(titles()).toEqual(["作業0", "作業1", "作業2"]);
  });

  it.each(["metaKey", "ctrlKey"] as const)("%s+Enterで保存し、文字変換中は保存しない", (modifier) => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    const input = screen.getByRole("textbox", { name: "グループ名" });
    fireEvent.change(input, { target: { value: "変更後" } });
    fireEvent.keyDown(input, { key: "Enter", [modifier]: true, isComposing: true });
    expect(readExecutionGroups(date)[0].name).toBe("最初");
    fireEvent.keyDown(input, { key: "Enter", [modifier]: true });
    expect(readExecutionGroups(date)[0].name).toBe("変更後");
    expect(screen.queryByRole("dialog", { name: "作業グループを編集" })).toBeNull();
  });

  it("空の名前は保存せず、キャンセルと確定済みの日を扱う", () => {
    const view = render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    fireEvent.change(screen.getByRole("textbox", { name: "グループ名" }), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "変更を保存" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(readExecutionGroups(date)[0].name).toBe("最初");
    view.unmount();
    render(<Harness finalizedAt={`${date}T18:00:00Z`} />);
    expect(screen.getByRole("button", { name: "最初を編集" }).hasAttribute("disabled")).toBe(true);
  });

  it("作業の追加と除外を同時に保存し、所属と対応順を更新する", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /作業1/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /作業3/ }));
    fireEvent.click(screen.getByRole("button", { name: "変更を保存" }));
    expect(readExecutionGroups(date)).toEqual([{ id: "first", name: "最初", itemKeys: [keys[0], keys[2], keys[3]] }]);
    expect(orderChange).toHaveBeenLastCalledWith([keys[0], keys[2], keys[3], keys[1]]);
    expect(titles()).toEqual(["作業0", "作業2", "作業3"]);
  });

  it("名前変更と別グループからの移動を一度に保存する", () => {
    saveExecutionGroups(date, [
      { id: "first", name: "最初", itemKeys: keys.slice(0, 2) },
      { id: "second", name: "次", itemKeys: keys.slice(2) },
    ]);
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    fireEvent.change(screen.getByRole("textbox", { name: "グループ名" }), { target: { value: "まとめ" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /作業3/ }));
    fireEvent.click(screen.getByRole("button", { name: "変更を保存" }));
    expect(readExecutionGroups(date)).toEqual([{ id: "first", name: "まとめ", itemKeys: [keys[0], keys[1], keys[3]] }]);
    expect(orderChange).toHaveBeenLastCalledWith([keys[0], keys[1], keys[3], keys[2]]);
    expect(screen.getByRole("button", { name: "まとめを編集" })).toBeTruthy();
  });

  it("2件未満になる変更は保存できず、キャンセルで選択を破棄する", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "最初を編集" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /作業0/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /作業1/ }));
    expect(screen.getByRole("button", { name: "変更を保存" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(readExecutionGroups(date)[0].itemKeys).toEqual(keys.slice(0, 3));
    expect(orderChange).not.toHaveBeenCalled();
  });
});

describe("タスクごとにまとめる", () => {
  const workItems = [
    { ...tasks[0], title: "同じ名前", rangeIds: ["first", "second", "manual", "holding", "unset"] },
    { ...tasks[1], title: "同じ名前", rangeIds: ["first", "second"] },
    { ...tasks[2], title: "同じ名前", rangeIds: ["single"] },
    { ...tasks[3], rangeIds: ["manual"] },
  ].map(({ rangeIds, ...task }) => ({
    ...task,
    plannedRanges: rangeIds.map((id) => ({ id, title: id, startDate: date, endDate: date })),
  }));
  const manualGroup = { id: "manual", name: "手動グループ", itemKeys: ["task0:manual", "task3:manual"] };
  const holding = "holding:2:task0:holding";
  const unset = "unset:task0:unset";
  const initialOrder = [
    "task0:first", ...manualGroup.itemKeys, "task1:first", "task2:single", "task0:second", "task1:second", unset, holding,
  ];
  const groupButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "タスクごとにまとめる" });

  it("押したときだけタスクIDごとにまとめ、既存グループと一時待ち・順番未設定を保つ", () => {
    saveExecutionGroups(date, [manualGroup]);
    const view = render(<Harness workItems={workItems} initialOrder={initialOrder} />);
    expect(readExecutionGroups(date)).toEqual([manualGroup]);
    expect(orderChange).not.toHaveBeenCalled();
    expect(groupButton().disabled).toBe(false);

    fireEvent.click(groupButton());
    expect(readExecutionGroups(date)).toEqual([
      manualGroup,
      { id: expect.any(String), name: "同じ名前", itemKeys: ["task0:first", "task0:second"] },
      { id: expect.any(String), name: "同じ名前", itemKeys: ["task1:first", "task1:second"] },
    ]);
    const nextOrder = [
      "task0:first", "task0:second", ...manualGroup.itemKeys, "task1:first", "task1:second", "task2:single", unset, holding,
    ];
    expect(orderChange).toHaveBeenCalledExactlyOnceWith(nextOrder);
    expect(groupButton().disabled).toBe(true);
    view.unmount();
    render(<Harness workItems={workItems} initialOrder={nextOrder} />);
    expect(screen.getAllByRole("button", { name: "同じ名前を編集" })).toHaveLength(2);
    expect(groupButton().disabled).toBe(true);
  });

  it("対象がない日と確定済みの日では無効になる", () => {
    saveExecutionGroups(date, []);
    const view = render(<Harness />);
    expect(groupButton().disabled).toBe(true);
    view.unmount();
    render(<Harness workItems={workItems} initialOrder={initialOrder} finalizedAt={`${date}T18:00:00Z`} />);
    expect(groupButton().disabled).toBe(true);
  });
});
