import type {
  ColumnSplitAxis,
  ColumnWidthSpec,
  LayoutFrameInput,
  PaneCellSizing,
  PaneId,
  PaneRenderItem,
  PaneSizingConfiguration,
  Rect,
  ReservedCellRenderItem,
  WorkspaceColumn,
  WorkspacePane,
  WorkspaceScene,
  WorkspaceSplitNode,
} from "../types.js";
import {
  constrainPaneDimension,
  preferredPaneHeight,
  resolvePaneDefaults,
} from "./pane-defaults.js";

interface PaneGridSizing {
  configuration: PaneSizingConfiguration;
  widthForColumn: (column: WorkspaceColumn) => number;
}

interface PaneColumnSizing {
  configuration: PaneSizingConfiguration;
  columnWidth: number;
}

interface PaneCellLayout extends PaneCellSizing {
  pane: WorkspacePane | null;
  paneId: PaneId | null;
  reserved: boolean;
}

export type PaneDirection = "up" | "down" | "left" | "right";
export type PaneLocation = {
  columnIndex: number;
  planeColumnIndex: number;
  planeIndex: number;
  rowIndex: number;
};
export type ColumnGeometry = {
  gridMaxColumn: number;
  gridMinColumn: number;
  gridOffsetForColumn: (column: number) => number;
  gridWidthForColumn: (column: number) => number;
  offsets: number[];
  widths: number[];
};
export type GridColumnRange = {
  maxColumn: number;
  minColumn: number;
  originColumn: number;
};
export type GridRowGeometry = {
  gridMaxRow: number;
  gridMinRow: number;
  gridHeightForRow: (row: number) => number;
  gridOffsetForRow: (row: number) => number;
  totalHeight: number;
};
export type GridRowRange = {
  maxRow: number;
  minRow: number;
  originRow: number;
};
type PlaneGeometry = {
  heights: ReadonlyMap<number, number>;
  offsets: ReadonlyMap<number, number>;
  totalHeight: number;
};

export const minimumColumnWidth = 96;

export {
  applyOverviewZoom,
  OVERVIEW_MAX_ZOOM_SCALE,
  OVERVIEW_MIN_ZOOM,
  overviewScale,
  type OverviewCardSizeConstraints,
} from "./overview-scale.js";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isHorizontalDirection(
  direction: PaneDirection,
): direction is "left" | "right" {
  return direction === "left" || direction === "right";
}

export function nextNumericSuffix<T>(
  items: readonly T[],
  prefix: string,
  idForItem: (item: T) => string,
): number {
  let next = 0;
  for (const item of items) {
    const id = idForItem(item);
    if (!id.startsWith(prefix)) {
      continue;
    }
    const parsed = Number.parseInt(id.slice(prefix.length), 10);
    if (Number.isInteger(parsed)) {
      next = Math.max(next, parsed + 1);
    }
  }
  return next;
}

export function normalizedColumnWidthSpec(
  spec: ColumnWidthSpec,
): ColumnWidthSpec {
  if (spec.unit === "px") {
    return { unit: "px", value: Math.max(minimumColumnWidth, spec.value) };
  }
  return { unit: "proportion", value: clamp(spec.value, 0.1, 1) };
}

function planeGeometryForLayout({
  availableHeight,
  columns,
  fullSizePanes = false,
  maximizedPaneId = null,
  padding,
  paneById,
  planeGap,
  planeIndexes: indexes,
  rowGap,
  viewportHeight,
  sizing,
}: {
  availableHeight: number;
  columns: readonly WorkspaceColumn[];
  fullSizePanes?: boolean;
  maximizedPaneId?: PaneId | null;
  padding: number;
  paneById: Map<PaneId, WorkspacePane>;
  planeGap: number;
  planeIndexes: readonly number[];
  rowGap: number;
  viewportHeight: number;
  sizing?: PaneGridSizing;
}): PlaneGeometry {
  const heights = new Map<number, number>();
  const offsets = new Map<number, number>();
  const planeColumns = new Map<number, WorkspaceColumn[]>();
  for (const column of columns) {
    const members = planeColumns.get(column.planeIndex);
    if (members) members.push(column);
    else planeColumns.set(column.planeIndex, [column]);
  }
  let offset = 0;
  for (const planeIndex of indexes) {
    const height = planeOuterHeightForLayout({
      availableHeight,
      columns: planeColumns.get(planeIndex) ?? [],
      fullSizePanes,
      maximizedPaneId,
      padding,
      paneById,
      rowGap,
      viewportHeight,
      sizing,
    });
    heights.set(planeIndex, height);
    offsets.set(planeIndex, offset);
    offset += height + planeGap - padding * 2;
  }
  return {
    heights,
    offsets,
    totalHeight:
      indexes.length === 0
        ? Math.max(1, viewportHeight)
        : offset - planeGap + padding * 2,
  };
}

export function gridColumnGeometryForLayout({
  columnGap,
  defaultWidth,
  range,
  slotWidths,
}: {
  columnGap: number;
  defaultWidth: number;
  range: GridColumnRange;
  slotWidths: ReadonlyMap<number, number>;
}): Pick<
  ColumnGeometry,
  | "gridMaxColumn"
  | "gridMinColumn"
  | "gridOffsetForColumn"
  | "gridWidthForColumn"
> {
  const gridMinColumn = Math.min(range.minColumn, ...slotWidths.keys());
  const gridMaxColumn = Math.max(range.maxColumn, ...slotWidths.keys());
  const coordinateGeometry = sparseGridCoordinateGeometry({
    defaultValue: defaultWidth,
    originCoordinate: range.originColumn,
    overrides: slotWidths,
    stepGap: columnGap,
  });
  return {
    gridMaxColumn,
    gridMinColumn,
    gridOffsetForColumn: coordinateGeometry.offsetForCoordinate,
    gridWidthForColumn: coordinateGeometry.valueForCoordinate,
  };
}

export function originGridColumnRange(): GridColumnRange {
  return {
    maxColumn: 0,
    minColumn: 0,
    originColumn: 0,
  };
}

export function gridColumnRangeAt(originColumn: number): GridColumnRange {
  return {
    maxColumn: originColumn,
    minColumn: originColumn,
    originColumn,
  };
}

export function gridRowGeometryForLayout({
  availableHeight,
  columns,
  fullSizePanes = false,
  gridRange,
  maximizedPaneId = null,
  padding,
  paneById,
  planeGap,
  rowGap,
  viewportHeight,
  sizing,
}: {
  availableHeight: number;
  columns: readonly WorkspaceColumn[];
  fullSizePanes?: boolean;
  gridRange: GridRowRange;
  maximizedPaneId?: PaneId | null;
  padding: number;
  paneById: Map<PaneId, WorkspacePane>;
  planeGap: number;
  rowGap: number;
  viewportHeight: number;
  sizing?: PaneGridSizing;
}): GridRowGeometry {
  const structuralRows = [
    ...new Set(columns.map((column) => column.planeIndex)),
  ].toSorted((left, right) => left - right);
  const structuralGeometry = planeGeometryForLayout({
    availableHeight,
    columns,
    fullSizePanes,
    maximizedPaneId,
    padding,
    paneById,
    planeGap,
    planeIndexes: structuralRows,
    rowGap,
    viewportHeight,
    sizing,
  });
  const gridMinRow = Math.min(gridRange.minRow, ...structuralRows);
  const gridMaxRow = Math.max(gridRange.maxRow, ...structuralRows);
  const coordinateGeometry = sparseGridCoordinateGeometry({
    defaultValue: emptyPlaneOuterHeight({
      availableHeight,
      fullSizePanes,
      padding,
      viewportHeight,
      sizing,
    }),
    originCoordinate: gridRange.originRow,
    overrides: structuralGeometry.heights,
    stepGap: planeGap - padding * 2,
  });
  return {
    gridMaxRow,
    gridMinRow,
    gridHeightForRow: coordinateGeometry.valueForCoordinate,
    gridOffsetForRow: coordinateGeometry.offsetForCoordinate,
    totalHeight:
      coordinateGeometry.offsetForCoordinate(gridMaxRow) +
      coordinateGeometry.valueForCoordinate(gridMaxRow) -
      coordinateGeometry.offsetForCoordinate(gridMinRow),
  };
}

function emptyPlaneOuterHeight({
  availableHeight,
  fullSizePanes,
  padding,
  viewportHeight,
  sizing,
}: {
  availableHeight: number;
  fullSizePanes: boolean;
  padding: number;
  viewportHeight: number;
  sizing?: PaneGridSizing;
}): number {
  const defaults = resolvePaneDefaults(null, sizing?.configuration);
  const height =
    typeof defaults.height === "number" ? defaults.height : availableHeight;
  if (fullSizePanes) return Math.max(1, viewportHeight);
  const fullPaneSizing = sizing?.configuration.fullPaneSizing ?? false;
  return (
    constrainPaneDimension(
      height,
      fullPaneSizing ? undefined : defaults.minHeight,
      fullPaneSizing ? undefined : defaults.maxHeight,
      availableHeight,
      minimumPaneRenderHeightPx,
    ) +
    padding * 2
  );
}

function sparseGridCoordinateGeometry({
  defaultValue,
  originCoordinate,
  overrides,
  stepGap,
}: {
  defaultValue: number;
  originCoordinate: number;
  overrides: ReadonlyMap<number, number>;
  stepGap: number;
}): {
  offsetForCoordinate: (coordinate: number) => number;
  valueForCoordinate: (coordinate: number) => number;
} {
  const overrideCoordinates = [...overrides.keys()].toSorted(
    (left, right) => left - right,
  );
  const cumulativeDifferences = [0];
  for (const coordinate of overrideCoordinates) {
    cumulativeDifferences.push(
      (cumulativeDifferences.at(-1) ?? 0) +
        (overrides.get(coordinate) ?? defaultValue) -
        defaultValue,
    );
  }
  const valueForCoordinate = (coordinate: number): number =>
    overrides.get(coordinate) ?? defaultValue;
  const originDifference =
    cumulativeDifferences[
      firstCoordinateAtOrAfter(overrideCoordinates, originCoordinate)
    ] ?? 0;
  const offsetForCoordinate = (coordinate: number): number => {
    const distance = integerCoordinateDistance(originCoordinate, coordinate);
    return (
      distance * (defaultValue + stepGap) +
      ((cumulativeDifferences[
        firstCoordinateAtOrAfter(overrideCoordinates, coordinate)
      ] ?? 0) -
        originDifference)
    );
  };
  return { offsetForCoordinate, valueForCoordinate };
}

function integerCoordinateDistance(start: number, end: number): number {
  const distance = end - start;
  return Number.isSafeInteger(distance)
    ? distance
    : Number(BigInt(end) - BigInt(start));
}

function firstCoordinateAtOrAfter(
  coordinates: readonly number[],
  target: number,
): number {
  let lower = 0;
  let upper = coordinates.length;
  while (lower < upper) {
    const midpoint = lower + Math.floor((upper - lower) / 2);
    if ((coordinates[midpoint] ?? Number.POSITIVE_INFINITY) < target) {
      lower = midpoint + 1;
    } else {
      upper = midpoint;
    }
  }
  return lower;
}

export function originGridRowRange(): GridRowRange {
  return {
    maxRow: 0,
    minRow: 0,
    originRow: 0,
  };
}

export function gridRowRangeAt(originRow: number): GridRowRange {
  return {
    maxRow: originRow,
    minRow: originRow,
    originRow,
  };
}

export function scrollOffsetForGridColumn(
  scrollColumn: number,
  geometry: Pick<ColumnGeometry, "gridOffsetForColumn">,
): number {
  const lowerColumn = Math.floor(scrollColumn);
  const upperColumn = Math.ceil(scrollColumn);
  const progress = scrollColumn - lowerColumn;
  const lowerOffset = geometry.gridOffsetForColumn(lowerColumn);
  const upperOffset = geometry.gridOffsetForColumn(upperColumn);
  return lowerOffset + (upperOffset - lowerOffset) * progress;
}

export function scrollOffsetForGridRow(
  scrollRow: number,
  geometry: Pick<GridRowGeometry, "gridOffsetForRow">,
): number {
  const lowerRow = Math.floor(scrollRow);
  const upperRow = Math.ceil(scrollRow);
  const progress = scrollRow - lowerRow;
  const lowerOffset = geometry.gridOffsetForRow(lowerRow);
  const upperOffset = geometry.gridOffsetForRow(upperRow);
  return lowerOffset + (upperOffset - lowerOffset) * progress;
}

export function columnSplitAxis(
  column: Pick<WorkspaceColumn, "splitAxis">,
): ColumnSplitAxis {
  return column.splitAxis === "horizontal" ? "horizontal" : "vertical";
}

export function effectiveSplitTree(
  column: Pick<WorkspaceColumn, "cells" | "splitAxis" | "splitTree">,
): WorkspaceSplitNode | null {
  if (column.splitTree) return column.splitTree;
  if (column.splitAxis === "horizontal" && column.cells.length > 1) {
    const children: WorkspaceSplitNode[] = [];
    for (const cell of column.cells) {
      if (cell.paneId !== null) {
        children.push({ kind: "pane", paneId: cell.paneId, weight: cell.weight });
      }
    }
    if (children.length > 1) {
      return { kind: "split", axis: "horizontal", weight: 1, children };
    }
  }
  return null;
}

export function splitTreeAxisSpan(
  node: WorkspaceSplitNode,
  axis: ColumnSplitAxis,
): number {
  if (node.kind === "pane") return 1;
  if (node.children.length === 0) return 1;
  const spans = node.children.map((child) => splitTreeAxisSpan(child, axis));
  return node.axis === axis
    ? spans.reduce((sum, value) => sum + value, 0)
    : Math.max(...spans);
}

function splitTreeContainsPane(
  node: WorkspaceSplitNode,
  paneId: PaneId,
): boolean {
  if (node.kind === "pane") return node.paneId === paneId;
  return node.children.some((child) => splitTreeContainsPane(child, paneId));
}

function splitTreeTouchesEdge(
  node: WorkspaceSplitNode,
  paneId: PaneId,
  edge: "left" | "right" | "top" | "bottom",
): boolean {
  if (node.kind === "pane") return node.paneId === paneId;
  const axis: ColumnSplitAxis =
    edge === "left" || edge === "right" ? "horizontal" : "vertical";
  if (node.axis !== axis) {
    return node.children.some((child) =>
      splitTreeTouchesEdge(child, paneId, edge),
    );
  }
  const boundary =
    edge === "left" || edge === "top"
      ? node.children[0]
      : node.children[node.children.length - 1];
  return boundary ? splitTreeTouchesEdge(boundary, paneId, edge) : false;
}

export interface SplitTreeDividerMatch {
  readonly axis: ColumnSplitAxis;
  readonly first: WorkspaceSplitNode;
  readonly second: WorkspaceSplitNode;
}

export function findSplitTreeDivider(
  node: WorkspaceSplitNode,
  paneId: PaneId,
  edge: "left" | "right" | "top" | "bottom",
): SplitTreeDividerMatch | null {
  if (node.kind === "pane") return null;
  const childIndex = node.children.findIndex((child) =>
    splitTreeContainsPane(child, paneId),
  );
  if (childIndex === -1) return null;
  const deeper = findSplitTreeDivider(node.children[childIndex]!, paneId, edge);
  if (deeper) return deeper;
  const axis: ColumnSplitAxis =
    edge === "left" || edge === "right" ? "horizontal" : "vertical";
  if (node.axis !== axis) return null;
  const child = node.children[childIndex]!;
  if (!splitTreeTouchesEdge(child, paneId, edge)) return null;
  const forward = edge === "right" || edge === "bottom";
  const neighborIndex = childIndex + (forward ? 1 : -1);
  const neighbor = node.children[neighborIndex];
  if (!neighbor) return null;
  return {
    axis,
    first: forward ? child : neighbor,
    second: forward ? neighbor : child,
  };
}

export function updateSplitTreeDividerWeights(
  node: WorkspaceSplitNode,
  paneId: PaneId,
  edge: "left" | "right" | "top" | "bottom",
  firstWeight: number,
  secondWeight: number,
): WorkspaceSplitNode | null {
  if (node.kind === "pane") return null;
  const childIndex = node.children.findIndex((child) =>
    splitTreeContainsPane(child, paneId),
  );
  if (childIndex === -1) return null;
  const deeper = updateSplitTreeDividerWeights(
    node.children[childIndex]!,
    paneId,
    edge,
    firstWeight,
    secondWeight,
  );
  if (deeper) {
    const children = [...node.children];
    children[childIndex] = deeper;
    return { ...node, children };
  }
  const axis: ColumnSplitAxis =
    edge === "left" || edge === "right" ? "horizontal" : "vertical";
  if (node.axis !== axis) return null;
  const child = node.children[childIndex]!;
  if (!splitTreeTouchesEdge(child, paneId, edge)) return null;
  const forward = edge === "right" || edge === "bottom";
  const neighborIndex = childIndex + (forward ? 1 : -1);
  if (neighborIndex < 0 || neighborIndex >= node.children.length) return null;
  const firstIndex = forward ? childIndex : neighborIndex;
  const secondIndex = forward ? neighborIndex : childIndex;
  const children = [...node.children];
  children[firstIndex] = { ...children[firstIndex]!, weight: firstWeight };
  children[secondIndex] = { ...children[secondIndex]!, weight: secondWeight };
  return { ...node, children };
}

export function swapSplitTreeLeaves(
  node: WorkspaceSplitNode,
  firstPaneId: PaneId,
  secondPaneId: PaneId,
): WorkspaceSplitNode {
  if (node.kind === "pane") {
    if (node.paneId === firstPaneId) return { ...node, paneId: secondPaneId };
    if (node.paneId === secondPaneId) return { ...node, paneId: firstPaneId };
    return node;
  }
  return {
    ...node,
    children: node.children.map((child) =>
      swapSplitTreeLeaves(child, firstPaneId, secondPaneId),
    ),
  };
}

export function replaceSplitTreeLeaf(
  node: WorkspaceSplitNode,
  fromPaneId: PaneId,
  toPaneId: PaneId,
): WorkspaceSplitNode {
  if (node.kind === "pane") {
    return node.paneId === fromPaneId ? { ...node, paneId: toPaneId } : node;
  }
  return {
    ...node,
    children: node.children.map((child) =>
      replaceSplitTreeLeaf(child, fromPaneId, toPaneId),
    ),
  };
}

export function removeSplitTreeLeaf(
  node: WorkspaceSplitNode,
  paneId: PaneId,
): WorkspaceSplitNode | null {
  if (node.kind === "pane") {
    return node.paneId === paneId ? null : node;
  }
  const children = node.children
    .map((child) => removeSplitTreeLeaf(child, paneId))
    .filter((child): child is WorkspaceSplitNode => child !== null);
  if (children.length === 0) return null;
  if (children.length === 1) {
    return { ...children[0]!, weight: node.weight };
  }
  return { ...node, children };
}

export function layoutSplitTree(
  node: WorkspaceSplitNode,
  rect: Rect,
  columnGap: number,
  rowGap: number,
  out = new Map<PaneId, Rect>(),
): Map<PaneId, Rect> {
  if (node.kind === "pane") {
    out.set(node.paneId, rect);
    return out;
  }
  const { children, axis } = node;
  if (children.length === 0) return out;
  if (children.length === 1) {
    return layoutSplitTree(children[0]!, rect, columnGap, rowGap, out);
  }
  const gap = axis === "horizontal" ? columnGap : rowGap;
  const totalGap = gap * (children.length - 1);
  const totalSize = axis === "horizontal" ? rect.width : rect.height;
  const usable = Math.max(children.length, totalSize - totalGap);
  const weights = children.map((child) =>
    Number.isFinite(child.weight) && child.weight > 0 ? child.weight : 1,
  );
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || children.length;
  let cursor = axis === "horizontal" ? rect.x : rect.y;
  for (const [index, child] of children.entries()) {
    const span = Math.max(1, (usable * weights[index]!) / totalWeight);
    const childRect: Rect =
      axis === "horizontal"
        ? { x: cursor, y: rect.y, width: span, height: rect.height }
        : { x: rect.x, y: cursor, width: rect.width, height: span };
    layoutSplitTree(child, childRect, columnGap, rowGap, out);
    cursor += span + gap;
  }
  return out;
}

export function paneWidthsForHorizontalSplit(
  cells: readonly { weight: number }[],
  columnWidth: number,
  columnGap: number,
): number[] {
  if (cells.length === 0) return [];
  if (cells.length === 1) return [Math.max(1, columnWidth)];
  const totalGap = columnGap * (cells.length - 1);
  const usable = Math.max(cells.length, columnWidth - totalGap);
  const weights = cells.map((cell) =>
    Number.isFinite(cell.weight) && cell.weight > 0 ? cell.weight : 1,
  );
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || cells.length;
  return weights.map((weight) => Math.max(1, (usable * weight) / totalWeight));
}

export function pushColumnItems({
  availableHeight,
  column,
  columnWidth,
  focusedPaneId,
  fullSizePanes = false,
  maximizedPaneId = null,
  moving,
  paneById,
  presentationMode,
  push,
  pushReservedCell,
  scale,
  scene,
  x,
  yOffset = 0,
}: {
  availableHeight: number;
  column: WorkspaceColumn;
  columnWidth: number;
  focusedPaneId: PaneId | null;
  fullSizePanes?: boolean;
  maximizedPaneId?: PaneId | null;
  moving: boolean;
  paneById: Map<PaneId, WorkspacePane>;
  presentationMode: LayoutFrameInput["presentationMode"];
  push: (item: PaneRenderItem) => void;
  pushReservedCell?: (item: ReservedCellRenderItem) => void;
  scale: number;
  scene: Pick<
    WorkspaceScene,
    "columnGap" | "padding" | "rowGap" | "paneDefaults" | "paneTypeDefaults"
  >;
  x: number;
  yOffset?: number;
}) {
  const cells = paneCellsForColumn(column, paneById);
  const tree = effectiveSplitTree(column);
  if (tree && cells.length > 1) {
    const cellHeight = Math.max(
      minimumPaneRenderHeightPx,
      ...cells.map(
        (cell) =>
          paneHeightsForColumn([cell], availableHeight, 0, {
            fullSizePanes,
            maximizedPaneId,
            sizing: { configuration: scene, columnWidth },
          })[0] ?? minimumPaneRenderHeightPx,
      ),
    );
    const rects = layoutSplitTree(
      tree,
      { x: 0, y: 0, width: columnWidth, height: cellHeight },
      scene.columnGap,
      scene.rowGap,
    );
    const originY = yOffset + scene.padding * scale;
    for (const cell of cells) {
      const pane = cell.pane;
      if (!pane) continue;
      const rect = rects.get(pane.paneId);
      if (!rect) continue;
      const maximized = pane.paneId === maximizedPaneId;
      const focused = pane.paneId === focusedPaneId;
      push({
        focused,
        height: rect.height,
        maximized,
        moving,
        opacity: 1,
        paneId: pane.paneId,
        planeIndex: column.planeIndex,
        presentationMode,
        resizing: false,
        runtimeState: "live",
        scale,
        surfaceId: pane.surfaceId,
        surfaceKind: pane.surfaceKind,
        settledVisible: false,
        visible: true,
        width: rect.width,
        x: x + rect.x * scale,
        y: originY + rect.y * scale,
        z: focused ? 2 : 1,
      });
    }
    return;
  }
  const totalGap = scene.rowGap * Math.max(0, cells.length - 1);
  const heights = paneHeightsForColumn(cells, availableHeight, totalGap, {
    fullSizePanes,
    maximizedPaneId,
    sizing: { configuration: scene, columnWidth },
  });
  let y = yOffset + scene.padding * scale;

  for (const [index, cell] of cells.entries()) {
    const pane = cell.pane;
    const height = heights[index] ?? minimumPaneRenderHeightPx;
    if (!pane) {
      pushReservedCellItem({
        cell,
        column,
        columnWidth,
        height,
        presentationMode,
        pushReservedCell,
        rowIndex: index,
        scale,
        x,
        y,
      });
      y += (height + scene.rowGap) * scale;
      continue;
    }
    const maximized = pane.paneId === maximizedPaneId;
    const focused = pane.paneId === focusedPaneId;
    push({
      focused,
      height,
      maximized,
      moving,
      opacity: 1,
      paneId: pane.paneId,
      planeIndex: column.planeIndex,
      presentationMode,
      resizing: false,
      runtimeState: "live",
      scale,
      surfaceId: pane.surfaceId,
      surfaceKind: pane.surfaceKind,
      settledVisible: false,
      visible: true,
      width: columnWidth,
      x,
      y,
      z: focused ? 2 : 1,
    });
    y += (height + scene.rowGap) * scale;
  }
}

function pushReservedCellItem({
  cell,
  column,
  columnWidth,
  height,
  presentationMode,
  pushReservedCell,
  rowIndex,
  scale,
  x,
  y,
}: {
  cell: PaneCellLayout;
  column: WorkspaceColumn;
  columnWidth: number;
  height: number;
  presentationMode: LayoutFrameInput["presentationMode"];
  pushReservedCell: ((item: ReservedCellRenderItem) => void) | undefined;
  rowIndex: number;
  scale: number;
  x: number;
  y: number;
}): void {
  if (!cell.reserved) {
    return;
  }
  pushReservedCell?.({
    columnId: column.columnId,
    height,
    planeIndex: column.planeIndex,
    presentationMode,
    rowIndex,
    scale,
    width: columnWidth,
    x,
    y,
  });
}

const minimumPaneRenderHeightPx = 42;

function planeOuterHeightForLayout({
  availableHeight,
  columns,
  fullSizePanes,
  maximizedPaneId,
  padding,
  paneById,
  rowGap,
  viewportHeight,
  sizing,
}: {
  availableHeight: number;
  columns: readonly WorkspaceColumn[];
  fullSizePanes: boolean;
  maximizedPaneId: PaneId | null;
  padding: number;
  paneById: Map<PaneId, WorkspacePane>;
  rowGap: number;
  viewportHeight: number;
  sizing?: PaneGridSizing;
}): number {
  if (columns.length === 0) {
    return Math.max(1, viewportHeight);
  }
  const columnHeights = columns.map((column) =>
    columnContentHeightForLayout({
      availableHeight,
      column,
      fullSizePanes,
      maximizedPaneId,
      paneById,
      rowGap,
      sizing,
    }),
  );
  return Math.max(1, Math.max(...columnHeights) + padding * 2);
}

function columnContentHeightForLayout({
  sizing,
  availableHeight,
  column,
  fullSizePanes,
  maximizedPaneId,
  paneById,
  rowGap,
}: {
  availableHeight: number;
  column: WorkspaceColumn;
  fullSizePanes: boolean;
  maximizedPaneId: PaneId | null;
  paneById: Map<PaneId, WorkspacePane>;
  rowGap: number;
  sizing?: PaneGridSizing;
}): number {
  const cells = paneCellsForColumn(column, paneById);
  if (cells.length === 0) {
    return Math.max(1, availableHeight);
  }
  const columnSizing = sizing
    ? {
        configuration: sizing.configuration,
        columnWidth: sizing.widthForColumn(column),
      }
    : undefined;
  if (effectiveSplitTree(column) && cells.length > 1) {
    return Math.max(
      minimumPaneRenderHeightPx,
      ...cells.map(
        (cell) =>
          paneHeightsForColumn([cell], availableHeight, 0, {
            fullSizePanes,
            maximizedPaneId,
            sizing: columnSizing,
          })[0] ?? minimumPaneRenderHeightPx,
      ),
    );
  }
  const totalGap = rowGap * Math.max(0, cells.length - 1);
  const heights = paneHeightsForColumn(cells, availableHeight, totalGap, {
    fullSizePanes,
    maximizedPaneId,
    sizing: columnSizing,
  });
  return heights.reduce((total, height) => total + height, 0) + totalGap;
}

export function paneHeightsForColumn(
  cells: readonly PaneCellLayout[],
  availableHeight: number,
  totalGap: number,
  {
    fullSizePanes = false,
    maximizedPaneId = null,
    sizing,
  }: {
    fullSizePanes?: boolean;
    maximizedPaneId?: PaneId | null;
    sizing?: PaneColumnSizing;
  } = {},
): number[] {
  const defaults = cells.map((cell) =>
    cell.pane ? resolvePaneDefaults(cell.pane, sizing?.configuration) : {},
  );
  const limited = (index: number) =>
    !sizing?.configuration.fullPaneSizing &&
    (maximizedPaneId === null || cells[index]?.paneId !== maximizedPaneId);
  const constrain = (height: number, index: number) =>
    constrainPaneDimension(
      height,
      limited(index) ? defaults[index]?.minHeight : undefined,
      sizing?.configuration.fullPaneSizing
        ? undefined
        : defaults[index]?.maxHeight,
      availableHeight,
      minimumPaneRenderHeightPx,
    );
  if (fullSizePanes)
    return cells.map((_cell, index) => constrain(availableHeight, index));
  const fixedHeights = cells.map((cell, index) => {
    if (cell.paneId !== null && cell.paneId === maximizedPaneId)
      return constrain(availableHeight, index);
    const preferred =
      cell.heightPx ??
      (sizing
        ? preferredPaneHeight(
            defaults[index] ?? {},
            sizing.columnWidth,
            availableHeight,
          )
        : undefined);
    return preferred === undefined ? null : constrain(preferred, index);
  });
  const fixedHeightTotal = fixedHeights.reduce<number>(
    (total, height) => total + (height ?? 0),
    0,
  );
  const flexibleCells = cells.filter(
    (_cell, index) => fixedHeights[index] === null,
  );
  const flexibleWeightTotal = flexibleCells.reduce(
    (total, cell) => total + cell.weight,
    0,
  );
  const flexibleHeight = Math.max(
    minimumPaneRenderHeightPx * flexibleCells.length,
    availableHeight - totalGap - fixedHeightTotal,
  );
  return cells.map((cell, index) => {
    const fixedHeight = fixedHeights[index];
    return constrain(
      fixedHeight ??
        (flexibleHeight * cell.weight) / Math.max(0.1, flexibleWeightTotal),
      index,
    );
  });
}

export function paneCellsForColumn(
  column: WorkspaceColumn,
  paneById: ReadonlyMap<PaneId, WorkspacePane>,
): PaneCellLayout[] {
  return column.cells.map((cell) => {
    const paneId = cell.paneId;
    return {
      ...(cell.heightPx === undefined ? {} : { heightPx: cell.heightPx }),
      pane: paneId ? (paneById.get(paneId) ?? null) : null,
      paneId,
      reserved: cell.reserved,
      weight: cell.weight,
    };
  });
}
