import { columnSlotIndex } from "../layout/column-slots.js";
import {
  effectiveSplitTree,
  layoutSplitTree,
} from "../layout/layout-engine-helpers.js";
import type {
  FocusDirection,
  PaneId,
  Rect,
  WorkspaceColumn,
  WorkspaceGridCursor,
  WorkspaceScene,
} from "../types.js";

const horizontalDirections = new Set<FocusDirection>(["left", "right"]);

export interface WorkspaceCursorRunwayBounds {
  maxColumn: number;
  maxRow: number;
  minColumn: number;
  minRow: number;
}

export const layoutOriginCursor: Readonly<WorkspaceGridCursor> = {
  column: 0,
  row: 0,
  split: 0,
};

export function workspaceGridCursorsEqual(
  left: WorkspaceGridCursor,
  right: WorkspaceGridCursor,
): boolean {
  return (
    left.column === right.column &&
    left.row === right.row &&
    left.split === right.split
  );
}

export function assertWorkspaceGridCursor(cursor: WorkspaceGridCursor): void {
  if (
    !isRecord(cursor) ||
    !isSafeInteger(cursor.column) ||
    !isSafeInteger(cursor.row) ||
    !isNonNegativeSafeInteger(cursor.split)
  ) {
    throw new Error("Onirigiri layout has an invalid workspace grid cursor");
  }
}

export function workspaceColumnAtGridCursor(
  scene: Pick<WorkspaceScene, "columns">,
  cursor: WorkspaceGridCursor,
) {
  return (
    scene.columns.find(
      (column) =>
        column.planeIndex === cursor.row &&
        columnSlotIndex(column) === cursor.column,
    ) ?? null
  );
}

export function paneIdAtWorkspaceGridCursor(
  scene: WorkspaceScene,
  cursor: WorkspaceGridCursor,
): PaneId | null {
  return (
    workspaceColumnAtGridCursor(scene, cursor)?.cells[cursor.split]?.paneId ??
    null
  );
}

export function workspaceGridCursorForPane(
  scene: WorkspaceScene,
  paneId: PaneId,
): WorkspaceGridCursor | null {
  for (const column of scene.columns) {
    const split = column.cells.findIndex((cell) => cell.paneId === paneId);
    if (split >= 0) {
      return {
        column: columnSlotIndex(column),
        row: column.planeIndex,
        split,
      };
    }
  }
  return null;
}

export function normalizeWorkspaceGridCursor(
  scene: Pick<WorkspaceScene, "columns">,
  cursor: WorkspaceGridCursor,
): WorkspaceGridCursor {
  assertWorkspaceGridCursor(cursor);
  const column = workspaceColumnAtGridCursor(scene, cursor);
  if (!column || column.cells.length === 0) {
    return { column: cursor.column, row: cursor.row, split: 0 };
  }
  return {
    column: cursor.column,
    row: cursor.row,
    split: Math.min(cursor.split, column.cells.length - 1),
  };
}

export function nextWorkspaceGridCursor({
  cursor,
  direction,
  scene,
}: {
  cursor: WorkspaceGridCursor;
  direction: FocusDirection;
  scene: WorkspaceScene;
}): WorkspaceGridCursor | null {
  const current = normalizeWorkspaceGridCursor(scene, cursor);
  if (horizontalDirections.has(direction)) {
    return nextHorizontalGridCursor(current, direction, scene);
  }
  return nextVerticalGridCursor(current, direction, scene);
}

export function resolveWorkspaceCursorRunway(
  cursorRunway: number | undefined,
): number | null {
  if (cursorRunway === undefined) {
    return null;
  }
  if (!isNonNegativeSafeInteger(cursorRunway)) {
    throw new Error(
      "Onirigiri cursorRunway must be a non-negative safe integer",
    );
  }
  return cursorRunway;
}

export function workspacePaneCursorRunwayBounds(
  scene: WorkspaceScene,
): WorkspaceCursorRunwayBounds | null {
  let maxColumn = Number.MIN_SAFE_INTEGER;
  let maxRow = Number.MIN_SAFE_INTEGER;
  let minColumn = Number.MAX_SAFE_INTEGER;
  let minRow = Number.MAX_SAFE_INTEGER;
  let hasPane = false;
  for (const column of scene.columns) {
    if (!column.cells.some((cell) => cell.paneId !== null)) {
      continue;
    }
    const slotIndex = columnSlotIndex(column);
    hasPane = true;
    maxColumn = Math.max(maxColumn, slotIndex);
    maxRow = Math.max(maxRow, column.planeIndex);
    minColumn = Math.min(minColumn, slotIndex);
    minRow = Math.min(minRow, column.planeIndex);
  }
  return hasPane ? { maxColumn, maxRow, minColumn, minRow } : null;
}

export function workspaceCursorMoveIsWithinRunway({
  bounds,
  current,
  next,
  runway,
}: {
  bounds: WorkspaceCursorRunwayBounds | null;
  current: WorkspaceGridCursor;
  next: WorkspaceGridCursor;
  runway: number | null;
}): boolean {
  if (runway === null || bounds === null) {
    return true;
  }
  const expanded = {
    maxColumn: Math.min(Number.MAX_SAFE_INTEGER, bounds.maxColumn + runway),
    maxRow: Math.min(Number.MAX_SAFE_INTEGER, bounds.maxRow + runway),
    minColumn: Math.max(Number.MIN_SAFE_INTEGER, bounds.minColumn - runway),
    minRow: Math.max(Number.MIN_SAFE_INTEGER, bounds.minRow - runway),
  };
  if (cursorIsWithinBounds(next, expanded)) {
    return true;
  }
  if (current.column === next.column && current.row === next.row) {
    return true;
  }
  if (cursorIsWithinBounds(current, expanded)) {
    return false;
  }
  return cursorMovesTowardBounds(current, next, expanded);
}

function splitTreeRects(column: WorkspaceColumn): Map<PaneId, Rect> | null {
  const tree = effectiveSplitTree(column);
  if (!tree || column.cells.length < 2) return null;
  return layoutSplitTree(tree, { x: 0, y: 0, width: 1000, height: 1000 }, 0, 0);
}

function nextSplitInTree(
  column: WorkspaceColumn,
  currentSplit: number,
  direction: FocusDirection,
): number | null {
  const rects = splitTreeRects(column);
  if (!rects) return null;
  const currentId = column.cells[currentSplit]?.paneId;
  const source = currentId ? rects.get(currentId) : undefined;
  if (!source) return null;

  const horizontal = direction === "left" || direction === "right";
  const srcCenterX = source.x + source.width / 2;
  const srcCenterY = source.y + source.height / 2;
  const eps = 0.5;
  let bestIndex: number | null = null;
  let bestPrimary = Number.POSITIVE_INFINITY;
  let bestSecondary = Number.POSITIVE_INFINITY;

  for (const [index, cell] of column.cells.entries()) {
    if (index === currentSplit || !cell.paneId) continue;
    const target = rects.get(cell.paneId);
    if (!target) continue;

    let primary: number;
    let overlap: number;
    let secondary: number;
    if (horizontal) {
      primary =
        direction === "right"
          ? target.x - (source.x + source.width)
          : source.x - (target.x + target.width);
      overlap =
        Math.min(source.y + source.height, target.y + target.height) -
        Math.max(source.y, target.y);
      secondary = Math.abs(target.y + target.height / 2 - srcCenterY);
    } else {
      primary =
        direction === "down"
          ? target.y - (source.y + source.height)
          : source.y - (target.y + target.height);
      overlap =
        Math.min(source.x + source.width, target.x + target.width) -
        Math.max(source.x, target.x);
      secondary = Math.abs(target.x + target.width / 2 - srcCenterX);
    }
    if (primary < -eps || overlap <= eps) continue;
    const snappedPrimary = Math.max(0, primary);
    if (
      snappedPrimary < bestPrimary - eps ||
      (Math.abs(snappedPrimary - bestPrimary) <= eps && secondary < bestSecondary)
    ) {
      bestPrimary = snappedPrimary;
      bestSecondary = secondary;
      bestIndex = index;
    }
  }
  return bestIndex;
}

export function entrySplitForColumn(
  column: WorkspaceColumn,
  direction: FocusDirection,
): number {
  const rects = splitTreeRects(column);
  if (!rects) {
    return direction === "up" ? Math.max(0, column.cells.length - 1) : 0;
  }
  let bestIndex = 0;
  let bestPrimary = Number.POSITIVE_INFINITY;
  let bestSecondary = Number.POSITIVE_INFINITY;
  for (const [index, cell] of column.cells.entries()) {
    if (!cell.paneId) continue;
    const rect = rects.get(cell.paneId);
    if (!rect) continue;
    const primary =
      direction === "right"
        ? rect.x
        : direction === "left"
          ? 1000 - (rect.x + rect.width)
          : direction === "down"
            ? rect.y
            : 1000 - (rect.y + rect.height);
    const secondary =
      direction === "left" || direction === "right" ? rect.y : rect.x;
    if (
      primary < bestPrimary - 0.5 ||
      (Math.abs(primary - bestPrimary) <= 0.5 && secondary < bestSecondary)
    ) {
      bestPrimary = primary;
      bestSecondary = secondary;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function nextHorizontalGridCursor(
  current: WorkspaceGridCursor,
  direction: FocusDirection,
  scene: WorkspaceScene,
): WorkspaceGridCursor | null {
  const currentColumn = workspaceColumnAtGridCursor(scene, current);
  if (currentColumn) {
    const inside = nextSplitInTree(currentColumn, current.split, direction);
    if (inside !== null) {
      return { ...current, split: inside };
    }
  }
  const column = adjacentGridCoordinate(
    current.column,
    directionDelta(direction),
  );
  if (column === null) return null;
  const targetColumn = workspaceColumnAtGridCursor(scene, {
    column,
    row: current.row,
    split: 0,
  });
  const nextSplit =
    targetColumn && effectiveSplitTree(targetColumn)
      ? 0
      : currentColumn && effectiveSplitTree(currentColumn)
        ? 0
        : current.split;
  return normalizeWorkspaceGridCursor(scene, {
    ...current,
    column,
    split: nextSplit,
  });
}

function nextVerticalGridCursor(
  current: WorkspaceGridCursor,
  direction: FocusDirection,
  scene: WorkspaceScene,
): WorkspaceGridCursor | null {
  const currentColumn = workspaceColumnAtGridCursor(scene, current);
  if (currentColumn) {
    if (effectiveSplitTree(currentColumn)) {
      const inside = nextSplitInTree(currentColumn, current.split, direction);
      if (inside !== null) {
        return { ...current, split: inside };
      }
    } else {
      const split = current.split + directionDelta(direction);
      if (split >= 0 && split < currentColumn.cells.length) {
        return { ...current, split };
      }
    }
  }

  if (scene.gridAxes === "horizontal") {
    return null;
  }
  const row = adjacentGridCoordinate(current.row, directionDelta(direction));
  if (row === null) return null;
  return normalizeWorkspaceGridCursor(scene, {
    column: current.column,
    row,
    split: 0,
  });
}

function directionDelta(direction: FocusDirection): -1 | 1 {
  return direction === "left" || direction === "up" ? -1 : 1;
}

export function workspaceGridCursorAnnouncement(
  cursor: WorkspaceGridCursor,
  paneTitle: string | null,
): string {
  return `Grid cell (${String(cursor.column)}, ${String(cursor.row)}), split ${String(cursor.split + 1)}: ${paneTitle ?? "Empty cell"}.`;
}

function adjacentGridCoordinate(value: number, delta: -1 | 1): number | null {
  const adjacent = value + delta;
  return Number.isSafeInteger(adjacent) ? adjacent : null;
}

function cursorIsWithinBounds(
  cursor: WorkspaceGridCursor,
  bounds: WorkspaceCursorRunwayBounds,
): boolean {
  return (
    cursor.column >= bounds.minColumn &&
    cursor.column <= bounds.maxColumn &&
    cursor.row >= bounds.minRow &&
    cursor.row <= bounds.maxRow
  );
}

function cursorMovesTowardBounds(
  current: WorkspaceGridCursor,
  next: WorkspaceGridCursor,
  bounds: WorkspaceCursorRunwayBounds,
): boolean {
  return (
    (current.column < bounds.minColumn && next.column > current.column) ||
    (current.column > bounds.maxColumn && next.column < current.column) ||
    (current.row < bounds.minRow && next.row > current.row) ||
    (current.row > bounds.maxRow && next.row < current.row)
  );
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0;
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
