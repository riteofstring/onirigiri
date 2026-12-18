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

  it("supports nested horizontal + vertical splitTree inside one cell with 2D navigation", () => {
    const { scene } = createWorkspaceScene({
      columnGap: 12,
      defaultColumnWidth: { unit: "px", value: 800 },
      padding: 0,
      panes: [
        { paneId: "left", surfaceKind: "thread", title: "Left", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "rightTop", surfaceKind: "thread", title: "Right Top", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "rightBottom", surfaceKind: "thread", title: "Right Bottom", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "next", surfaceKind: "thread", title: "Next", columnId: "col-1", planeIndex: 0, slotIndex: 1 },
      ],
      rowGap: 12,
    });
    scene.columns[0]!.splitTree = {
      kind: "split",
      axis: "horizontal",
      weight: 1,
      children: [
        { kind: "pane", paneId: "left", weight: 1 },
        {
          kind: "split",
          axis: "vertical",
          weight: 1,
          children: [
            { kind: "pane", paneId: "rightTop", weight: 1 },
            { kind: "pane", paneId: "rightBottom", weight: 1 },
          ],
        },
      ],
    };

    const engine = new OnirigiriLayoutEngine(scene);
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

    const left = items.find((i) => i.paneId === "left")!;
    const rightTop = items.find((i) => i.paneId === "rightTop")!;
    const rightBottom = items.find((i) => i.paneId === "rightBottom")!;

    expect(left.width).toBeCloseTo(394, 1);
    expect(left.height).toBeCloseTo(900, 1);
    expect(rightTop.x).toBeCloseTo(406, 1);
    expect(rightTop.width).toBeCloseTo(394, 1);
    expect(rightTop.height).toBeCloseTo(444, 1);
    expect(rightBottom.x).toBeCloseTo(406, 1);
    expect(rightBottom.y).toBeCloseTo(456, 1);
    expect(rightBottom.width).toBeCloseTo(394, 1);
    expect(rightBottom.height).toBeCloseTo(444, 1);

    const store = new OnirigiriLayoutStore(engine, scene, { column: 0, row: 0, split: 0 });
    store.restoreLayout(serializeWorkspaceLayout(scene, { column: 0, row: 0, split: 0 }));
    expect(store.getSnapshot().focusedPaneId).toBe("left");
    expect(store.moveFocus("right")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("rightTop");
    expect(store.moveFocus("down")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("rightBottom");
    expect(store.moveFocus("up")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("rightTop");
    expect(store.moveFocus("left")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("left");
    expect(store.moveFocus("right")).toBe(true);
    expect(store.moveFocus("right")).toBe(true);
    expect(store.getSnapshot().focusedPaneId).toBe("next");
  });

  it("keeps the centered camera target steady when moving across side-by-side panes in the same cell", () => {
    const { scene } = createWorkspaceScene({
      columnGap: 12,
      defaultColumnWidth: { unit: "px", value: 800 },
      padding: 0,
      panes: [
        { paneId: "left", surfaceKind: "thread", title: "Left", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
        { paneId: "right", surfaceKind: "thread", title: "Right", columnId: "col-0", planeIndex: 0, slotIndex: 0 },
      ],
      rowGap: 12,
    });
    scene.columns[0]!.splitTree = {
      kind: "split",
      axis: "horizontal",
      weight: 1,
      children: [
        { kind: "pane", paneId: "left", weight: 1 },
        { kind: "pane", paneId: "right", weight: 1 },
      ],
    };

    const engine = new OnirigiriLayoutEngine(scene);
    const viewport = { x: 0, y: 0, width: 1600, height: 900 };
    const leftTarget = engine.gridCameraTarget(
      { column: 0, row: 0, split: 0 },
      viewport,
      "center",
    );
    const rightTarget = engine.gridCameraTarget(
      { column: 0, row: 0, split: 1 },
      viewport,
      "center",
    );
    expect(rightTarget.horizontalAnchorOffset).toBe(leftTarget.horizontalAnchorOffset);
    expect(rightTarget.verticalAnchorOffset).toBe(leftTarget.verticalAnchorOffset);
  });
});
