import type { PointerEvent as ReactPointerEvent } from "react";

import type { WorkspaceLayoutStore } from "../state/layout-store.js";
import {
  effectiveSplitTree,
  findSplitTreeDivider,
  splitTreeAxisSpan,
} from "../layout/layout-engine-helpers.js";
import { paneCellSizingForPane } from "../layout/pane-cell-sizing.js";
import { minimumPaneHeightPx } from "../panes/pane-resize-geometry.js";
import type {
  PaneId,
  PaneRenderItem,
  PaneResizeEdge,
  WorkspaceScene,
} from "../types.js";

export type PaneResizeStart = (
  event: ReactPointerEvent<HTMLButtonElement>,
  item: PaneRenderItem,
  edge: PaneResizeEdge,
  adjacentItem?: PaneRenderItem,
) => void;

interface BeginPaneResizeInput {
  adjacentItem?: PaneRenderItem;
  edge: PaneResizeEdge;
  event: ReactPointerEvent<HTMLButtonElement>;
  item: PaneRenderItem;
  renderItems: readonly PaneRenderItem[];
  scene: WorkspaceScene;
  store: WorkspaceLayoutStore;
}

const activeResizes = new WeakSet<WorkspaceLayoutStore>();

export function beginPaneResize({
  adjacentItem,
  edge,
  event,
  item,
  renderItems,
  scene,
  store,
}: BeginPaneResizeInput): void {
  event.preventDefault();
  event.stopPropagation();
  const ownerWindow = event.currentTarget.ownerDocument.defaultView;
  if (!ownerWindow || activeResizes.has(store)) {
    return;
  }
  const handle = event.currentTarget;
  const pointerId = event.pointerId;
  handle.setPointerCapture(pointerId);
  activeResizes.add(store);
  store.beginLayoutMutationGroup();
  const layoutRevision = store.getSnapshot().layoutRevision;
  const sourceColumn = scene.columns.find((column) =>
    column.cells.some((cell) => cell.paneId === item.paneId),
  );
  const sourceTree = sourceColumn ? effectiveSplitTree(sourceColumn) : null;
  const isSplitTreeDivider =
    sourceTree !== null &&
    findSplitTreeDivider(sourceTree, item.paneId, edge) !== null;
  const resize = paneResizeMoveHandler({
    adjacentItem,
    edge,
    item,
    renderItems,
    scene,
    startX: event.clientX,
    startY: event.clientY,
    store,
  });
  const move = (next: PointerEvent) => {
    if (next.pointerId === pointerId) resize(next);
  };
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    ownerWindow.removeEventListener("pointermove", move);
    ownerWindow.removeEventListener("pointerup", end);
    ownerWindow.removeEventListener("pointercancel", end);
    ownerWindow.removeEventListener("blur", finish);
    handle.removeEventListener("lostpointercapture", end);
    store.endLayoutMutationGroup();
    if (
      (edge === "top" || edge === "bottom") &&
      !adjacentItem &&
      !isSplitTreeDivider &&
      store.getSnapshot().layoutRevision !== layoutRevision
    ) {
      store.reanchorResizedRow(item.paneId);
    }
    activeResizes.delete(store);
    if (handle.hasPointerCapture(pointerId))
      handle.releasePointerCapture(pointerId);
  };
  const end = (next: PointerEvent) => {
    if (next.pointerId === pointerId) finish();
  };
  ownerWindow.addEventListener("pointermove", move);
  ownerWindow.addEventListener("pointerup", end);
  ownerWindow.addEventListener("pointercancel", end);
  ownerWindow.addEventListener("blur", finish);
  handle.addEventListener("lostpointercapture", end);
}

function paneResizeMoveHandler({
  adjacentItem,
  edge,
  item,
  renderItems,
  scene,
  startX,
  startY,
  store,
}: Omit<BeginPaneResizeInput, "event"> & { startX: number; startY: number }): (
  event: PointerEvent,
) => void {
  const sourceColumn = scene.columns.find((column) =>
    column.cells.some((cell) => cell.paneId === item.paneId),
  );
  const tree = sourceColumn ? effectiveSplitTree(sourceColumn) : null;
  if (tree) {
    const divider = findSplitTreeDivider(tree, item.paneId, edge);
    if (divider) {
      return splitTreeDividerMoveHandler({
        divider,
        edge,
        item,
        renderItems,
        scene,
        startX,
        startY,
        store,
      });
    }
  }
  if (edge === "left" || edge === "right") {
    return columnResizeMoveHandler(
      item,
      edge,
      columnResizeGeometry(item, renderItems, scene),
      startX,
      store,
    );
  }
  if (!adjacentItem) {
    return rowResizeMoveHandler(
      item,
      edge,
      rowResizeGeometry(item, renderItems, scene),
      startY,
      store,
    );
  }
  return edge === "bottom"
    ? splitResizeMoveHandler(item, adjacentItem, scene, startY, store)
    : splitResizeMoveHandler(adjacentItem, item, scene, startY, store);
}

function columnResizeMoveHandler(
  item: PaneRenderItem,
  edge: "left" | "right",
  geometry: { minimumWidth: number; startWidth: number },
  startX: number,
  store: WorkspaceLayoutStore,
): (event: PointerEvent) => void {
  const direction = edge === "left" ? -1 : 1;
  return (event) => {
    store.resizePaneColumn(
      item.paneId,
      {
        unit: "px",
        value: Math.max(
          geometry.minimumWidth,
          geometry.startWidth + (direction * (event.clientX - startX)) / item.scale,
        ),
      },
      edge === "left" ? "end" : "start",
    );
  };
}

function columnResizeGeometry(
  item: PaneRenderItem,
  renderItems: readonly PaneRenderItem[],
  scene: WorkspaceScene,
): { minimumWidth: number; startWidth: number } {
  const sourceColumn = scene.columns.find((column) =>
    column.cells.some((cell) => cell.paneId === item.paneId),
  );
  const sourcePaneIds = new Set(
    sourceColumn
      ? sourceColumn.cells.flatMap((cell) => (cell.paneId ? [cell.paneId] : []))
      : [item.paneId],
  );
  const sourceItems = renderItems.filter((candidate) =>
    sourcePaneIds.has(candidate.paneId),
  );
  const left = Math.min(item.x, ...sourceItems.map((candidate) => candidate.x));
  const right = Math.max(
    item.x + item.width * item.scale,
    ...sourceItems.map(
      (candidate) => candidate.x + candidate.width * candidate.scale,
    ),
  );
  const tree = sourceColumn ? effectiveSplitTree(sourceColumn) : null;
  const horizontalSpan = tree ? splitTreeAxisSpan(tree, "horizontal") : 1;
  return {
    minimumWidth:
      horizontalSpan * 180 + Math.max(0, horizontalSpan - 1) * scene.columnGap,
    startWidth: (right - left) / item.scale,
  };
}

function collectSplitNodePaneIds(
  node: { kind: string; paneId?: PaneId; children?: readonly unknown[] },
  out = new Set<PaneId>(),
): Set<PaneId> {
  if (node.kind === "pane" && node.paneId) {
    out.add(node.paneId);
  } else if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectSplitNodePaneIds(
        child as { kind: string; paneId?: PaneId; children?: readonly unknown[] },
        out,
      );
    }
  }
  return out;
}

function splitTreeDividerMoveHandler({
  divider,
  edge,
  item,
  renderItems,
  scene,
  startX,
  startY,
  store,
}: {
  divider: NonNullable<ReturnType<typeof findSplitTreeDivider>>;
  edge: PaneResizeEdge;
  item: PaneRenderItem;
  renderItems: readonly PaneRenderItem[];
  scene: WorkspaceScene;
  startX: number;
  startY: number;
  store: WorkspaceLayoutStore;
}): (event: PointerEvent) => void {
  const horizontal = divider.axis === "horizontal";
  const firstIds = collectSplitNodePaneIds(divider.first);
  const secondIds = collectSplitNodePaneIds(divider.second);
  const spanFor = (ids: ReadonlySet<PaneId>) => {
    const items = renderItems.filter((candidate) => ids.has(candidate.paneId));
    if (items.length === 0) return horizontal ? item.width : item.height;
    const min = Math.min(
      ...items.map((candidate) => (horizontal ? candidate.x : candidate.y)),
    );
    const max = Math.max(
      ...items.map((candidate) =>
        horizontal
          ? candidate.x + candidate.width * candidate.scale
          : candidate.y + candidate.height * candidate.scale,
      ),
    );
    return Math.max(1, (max - min) / item.scale);
  };
  const firstStart = spanFor(firstIds);
  const secondStart = spanFor(secondIds);
  const pairSpan = firstStart + secondStart;
  const pairWeight = Math.max(0.2, divider.first.weight + divider.second.weight);
  const minLeaf = horizontal ? 180 : minimumPaneHeightPx;
  const firstMin = Math.min(
    splitTreeAxisSpan(divider.first, divider.axis) * minLeaf +
      Math.max(0, splitTreeAxisSpan(divider.first, divider.axis) - 1) *
        (horizontal ? scene.columnGap : scene.rowGap),
    Math.max(1, Math.floor((pairSpan - 1) / 2)),
  );
  const secondMin = Math.min(
    splitTreeAxisSpan(divider.second, divider.axis) * minLeaf +
      Math.max(0, splitTreeAxisSpan(divider.second, divider.axis) - 1) *
        (horizontal ? scene.columnGap : scene.rowGap),
    Math.max(1, Math.floor((pairSpan - 1) / 2)),
  );
  return (event) => {
    const delta =
      (horizontal ? event.clientX - startX : event.clientY - startY) /
      item.scale;
    const nextFirst = Math.min(
      pairSpan - secondMin,
      Math.max(firstMin, firstStart + delta),
    );
    const firstWeight = (pairWeight * nextFirst) / Math.max(1, pairSpan);
    store.resizeSplitTree(
      item.paneId,
      edge,
      Math.max(0.1, firstWeight),
      Math.max(0.1, pairWeight - firstWeight),
    );
  };
}

function rowResizeMoveHandler(
  item: PaneRenderItem,
  edge: "bottom" | "top",
  geometry: { minimumHeight: number; startHeight: number },
  startY: number,
  store: WorkspaceLayoutStore,
): (event: PointerEvent) => void {
  const direction = edge === "top" ? -1 : 1;
  return (event) => {
    store.resizePaneRow(
      item.paneId,
      Math.max(
        geometry.minimumHeight,
        geometry.startHeight +
          (direction * (event.clientY - startY)) / item.scale,
      ),
      edge === "top" ? "end" : "start",
    );
  };
}

function rowResizeGeometry(
  item: PaneRenderItem,
  renderItems: readonly PaneRenderItem[],
  scene: WorkspaceScene,
): { minimumHeight: number; startHeight: number } {
  const sourceColumn = scene.columns.find((column) =>
    column.cells.some((cell) => cell.paneId === item.paneId),
  );
  const sourcePaneIds = new Set(
    sourceColumn
      ? sourceColumn.cells.flatMap((cell) => (cell.paneId ? [cell.paneId] : []))
      : [item.paneId],
  );
  const sourceItems = renderItems.filter((candidate) =>
    sourcePaneIds.has(candidate.paneId),
  );
  const top = Math.min(item.y, ...sourceItems.map((candidate) => candidate.y));
  const bottom = Math.max(
    item.y + item.height * item.scale,
    ...sourceItems.map(
      (candidate) => candidate.y + candidate.height * candidate.scale,
    ),
  );
  const planeIndex = sourceColumn ? sourceColumn.planeIndex : item.planeIndex;
  const maximumStackSize = Math.max(
    1,
    ...scene.columns
      .filter((column) => column.planeIndex === planeIndex)
      .map((column) => {
        const tree = effectiveSplitTree(column);
        return tree
          ? splitTreeAxisSpan(tree, "vertical")
          : column.cells.filter((cell) => cell.paneId !== null).length;
      }),
  );
  return {
    minimumHeight:
      maximumStackSize * minimumPaneHeightPx +
      Math.max(0, maximumStackSize - 1) * scene.rowGap,
    startHeight: (bottom - top) / item.scale,
  };
}

function splitResizeMoveHandler(
  item: PaneRenderItem,
  adjacentItem: PaneRenderItem,
  scene: WorkspaceScene,
  startY: number,
  store: WorkspaceLayoutStore,
): (event: PointerEvent) => void {
  const pairHeight = item.height + adjacentItem.height;
  const pairWeight = Math.max(
    0.2,
    paneWeight(scene, item.paneId) + paneWeight(scene, adjacentItem.paneId),
  );
  const minimumSplitHeight = Math.min(
    minimumPaneHeightPx,
    Math.max(1, Math.floor((pairHeight - 1) / 2)),
  );
  return (event) => {
    const upperHeight = Math.min(
      pairHeight - minimumSplitHeight,
      Math.max(
        minimumSplitHeight,
        item.height + (event.clientY - startY) / item.scale,
      ),
    );
    const upperWeight = (pairWeight * upperHeight) / Math.max(1, pairHeight);
    store.resizePaneSplit(
      item.paneId,
      adjacentItem.paneId,
      Math.max(0.1, upperWeight),
      Math.max(0.1, pairWeight - upperWeight),
    );
  };
}

function paneWeight(scene: WorkspaceScene, paneId: PaneId): number {
  return paneCellSizingForPane(scene, paneId)?.weight ?? 1;
}
