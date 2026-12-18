import { describe, expect, it } from "vitest";
import {
  OnirigiriLayoutEngine,
  OnirigiriLayoutStore,
  createWorkspaceScene,
  serializeWorkspaceLayout,
} from "../src/index.js";

describe("same-cell horizontal splits (splitAxis: 'horizontal')", () => {
  it("lays out cells side-by-side inside one column width and navigates left/right across them", () => {
    const { scene: baseScene } = createWorkspaceScene({
      columnGap: 12,
      defaultColumnWidth: { unit: "px", value: 800 },
      padding: 0,
      panes: [
        { paneId: "left", surfaceKind: "thread", title: "Left", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "right", surfaceKind: "thread", title: "Right", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "next", surfaceKind: "thread", title: "Next", columnId: "col-1", planeIndex: 0, slotIndex: 1 },
      ],
      rowGap: 12,
    });
    baseScene.columns[0]!.splitAxis = "horizontal";

    const engine = new OnirigiriLayoutEngine(baseScene);
    const viewport = { x: 0, y: 0, width: 1600, height: 900 };
    const items: Array<{ paneId: string; x: number; y: number; width: number; height: number }> = [];
    engine.renderFrame(
      {
        cursor: { column: 0, row: 0, split: 0 },
        focusedPaneId: "left",
        maximizedPaneId: null,
        movementPhase: "idle",
        presentationMode: "normal",
        scrollColumn: 0,
        scrollRow: 0,
        viewport,
      },
      (item) => items.push(item),
    );

    const leftItem = items.find((item) => item.paneId === "left")!;
    const rightItem = items.find((item) => item.paneId === "right")!;
    const nextItem = items.find((item) => item.paneId === "next")!;

    // Both panes sit side-by-side inside col-0 (width 800, columnGap 12 -> 394 each)
    expect(leftItem.width).toBeCloseTo(394, 1);
    expect(rightItem.width).toBeCloseTo(394, 1);
    expect(rightItem.x - (leftItem.x + leftItem.width)).toBeCloseTo(12, 1);
    expect(leftItem.y).toBe(rightItem.y);
    expect(leftItem.height).toBe(rightItem.height);
    expect(leftItem.height).toBe(nextItem.height);

    // Cursor navigation steps left -> right -> next, then left -> right -> left
    const store = new OnirigiriLayoutStore(engine, baseScene, { column: 0, row: 0, split: 0 });
    store.restoreLayout(serializeWorkspaceLayout(baseScene, { column: 0, row: 0, split: 0 }));
    expect(store.getSnapshot().focusedPaneId).toBe("left");
    expect(store.moveFocus("right")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("right");
    expect(store.moveFocus("right")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("next");
    expect(store.moveFocus("left")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("right");
    expect(store.moveFocus("left")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("left");
  });
});
