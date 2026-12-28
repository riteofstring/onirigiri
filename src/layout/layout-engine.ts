import { columnSlotIndex } from "./column-slots.js";
import { WorkspaceLayoutEngineBase } from "./layout-engine-base.js";
import {
  clamp,
  effectiveSplitTree,
  gridColumnRangeAt,
  gridRowRangeAt,
  isHorizontalDirection,
  layoutSplitTree,
  paneCellsForColumn,
  paneHeightsForColumn,
  removeSplitTreeLeaf,
  replaceSplitTreeLeaf,
  swapSplitTreeLeaves,
  type ColumnGeometry,
  type GridRowGeometry,
  type PaneDirection,
  type PaneLocation,
  scrollOffsetForGridColumn,
  scrollOffsetForGridRow,
} from "./layout-engine-helpers.js";
import {
  normalizedPaneWeight,
  paneSurfaceForRequest,
} from "./layout-engine-normalization.js";
import {
  emptyPaneMoveCell,
  finiteFrameValue,
  isOrdinaryOccupiedCell,
  placementToDirection,
} from "./layout-engine-rearrangement-helpers.js";
import {
  overviewLayoutGeometry,
  renderNormalLayoutFrame,
} from "./layout-engine-rendering.js";
import {
  nextWorkspaceGridCursor,
  normalizeWorkspaceGridCursor,
  workspaceGridCursorForPane,
} from "../workspace/workspace-grid-cursor.js";
import type {
  ColumnId,
  LayoutEngine,
  LayoutFrameInput,
  OpenPaneRequest,
  PaneId,
  PaneInsertionPlacement,
  PaneMoveDirection,
  PaneRenderItem,
  PaneWorldBox,
  Rect,
  ReservedCellRenderItem,
  WorkspaceColumn,
  WorkspaceCell,
  WorkspaceGridCameraTarget,
  WorkspaceGridCellBox,
  WorkspaceGridCursor,
  WorkspaceGridCursorRenderItem,
  WorkspaceGridOrigin,
  WorkspaceFocusAnchor,
  WorkspaceSplitNode,
  WorkspaceFocusCamera,
  WorkspaceFocusPlacement,
  WorkspacePane,
  WorkspaceScene,
} from "../types.js";

interface FocusReveal {
  current: WorkspaceGridCameraTarget;
  camera: WorkspaceFocusCamera;
  placement: WorkspaceFocusPlacement;
  vertical: boolean;
}

interface PaneSplitInsertion {
  sourceCell: WorkspaceCell;
  sourceColumn: WorkspaceColumn;
  targetCell: WorkspaceCell & { paneId: PaneId; reserved: false };
  targetColumn: WorkspaceColumn;
}

interface PaneMoveContext {
  sourceCell: WorkspaceCell;
  sourceColumn: WorkspaceColumn;
  targetCursor: WorkspaceGridCursor;
}

export class WorkspaceLikeLayoutEngine
  extends WorkspaceLayoutEngineBase
  implements LayoutEngine
{
  gridGeometryOrigin(cursor: WorkspaceGridCursor): WorkspaceGridOrigin {
    return floatingGridOrigin(cursor);
  }

  forkForWorldGeometry(scene: WorkspaceScene): WorkspaceLikeLayoutEngine {
    const fork = new WorkspaceLikeLayoutEngine(scene, this.options);
    fork.setCompactLayout(this.compactLayout, this.compactPanePeekPx);
    return fork;
  }

  closePane(paneId: PaneId): void {
    this.paneById.delete(paneId);
    for (const column of this.columns) {
      for (const cell of column.cells) {
        if (cell.paneId === paneId) {
          this.clearSourceCellAndPruneSplitTree(column, cell, paneId);
        }
      }
    }
    for (const column of this.columns) {
      this.normalizeTransientCells(column);
    }
    this.removeEmptyColumns();
  }
  paneCount(): number {
    return this.paneById.size;
  }
  paneLocation(paneId: PaneId): PaneLocation | null {
    return this.locationForPane(paneId);
  }

  movePane(paneId: PaneId, direction: PaneMoveDirection): boolean {
    const context = this.paneMoveContext(paneId, direction);
    if (!context) {
      return false;
    }
    const { sourceCell, sourceColumn, targetCursor } = context;
    const targetColumn =
      this.columns.find(
        (column) =>
          column.planeIndex === targetCursor.row &&
          columnSlotIndex(column) === targetCursor.column,
      ) ??
      this.materializePaneMoveDestination(
        targetCursor,
        sourceColumn,
        sourceCell,
      );
    return this.movePaneToCell(
      paneId,
      sourceColumn.columnId,
      targetColumn,
      targetCursor.split,
    );
  }

  private paneMoveContext(
    paneId: PaneId,
    direction: PaneMoveDirection,
  ): PaneMoveContext | null {
    const scene = this.toScene();
    const sourceCursor = workspaceGridCursorForPane(scene, paneId);
    if (!sourceCursor) {
      return null;
    }
    const targetCursor = nextWorkspaceGridCursor({
      cursor: sourceCursor,
      direction,
      scene,
    });
    if (!targetCursor) {
      return null;
    }
    const source = this.locationForPane(paneId);
    if (!source) {
      return null;
    }
    const sourceColumn = this.columns[source.columnIndex];
    const sourceCell = sourceColumn?.cells[source.rowIndex];
    if (!sourceColumn || !sourceCell) {
      return null;
    }
    return { sourceCell, sourceColumn, targetCursor };
  }

  private movePaneToCell(
    paneId: PaneId,
    sourceColumnId: ColumnId,
    targetColumn: WorkspaceColumn,
    targetRowIndex: number,
  ): boolean {
    const currentSourceColumn = this.requireColumn(sourceColumnId);
    const currentSourceRowIndex = currentSourceColumn.cells.findIndex(
      (cell) => cell.paneId === paneId,
    );
    if (currentSourceRowIndex < 0) {
      return false;
    }
    const targetCell = targetColumn.cells[targetRowIndex];
    const currentSourceCell = currentSourceColumn.cells[currentSourceRowIndex];
    if (!currentSourceCell || !targetCell) {
      return false;
    }
    const targetPaneId = targetCell.paneId;
    if (targetPaneId) {
      currentSourceCell.paneId = targetPaneId;
      targetCell.paneId = paneId;
      if (currentSourceColumn === targetColumn) {
        if (currentSourceColumn.splitTree) {
          currentSourceColumn.splitTree = swapSplitTreeLeaves(
            currentSourceColumn.splitTree,
            paneId,
            targetPaneId,
          );
        }
      } else {
        if (currentSourceColumn.splitTree) {
          currentSourceColumn.splitTree = replaceSplitTreeLeaf(
            currentSourceColumn.splitTree,
            paneId,
            targetPaneId,
          );
        }
        if (targetColumn.splitTree) {
          targetColumn.splitTree = replaceSplitTreeLeaf(
            targetColumn.splitTree,
            targetPaneId,
            paneId,
          );
        }
      }
      this.movePaneStateToColumn(paneId, targetColumn.columnId);
      this.movePaneStateToColumn(targetPaneId, currentSourceColumn.columnId);
      return true;
    }

    this.clearSourceCellAndPruneSplitTree(
      currentSourceColumn,
      currentSourceCell,
      paneId,
    );
    targetCell.paneId = paneId;
    targetCell.reserved = false;
    if (targetColumn.splitTree) {
      targetColumn.splitTree = {
        axis: "vertical",
        children: [
          targetColumn.splitTree,
          { kind: "pane", paneId, weight: targetCell.weight },
        ],
        kind: "split",
        weight: 1,
      };
    }
    this.movePaneStateToColumn(paneId, targetColumn.columnId);
    this.normalizeTransientCells(currentSourceColumn);
    this.removeEmptyColumns();
    return true;
  }

  private clearSourceCellAndPruneSplitTree(
    column: WorkspaceColumn,
    cell: WorkspaceCell,
    paneId: PaneId,
  ): void {
    cell.paneId = null;
    cell.reserved = false;
    if (!column.splitTree) {
      return;
    }
    const pruned = removeSplitTreeLeaf(column.splitTree, paneId);
    if (pruned && pruned.kind === "split") {
      column.splitTree = pruned;
    } else {
      delete column.splitTree;
      delete column.splitAxis;
    }
  }

  private materializePaneMoveDestination(
    cursor: WorkspaceGridCursor,
    sourceColumn: WorkspaceColumn,
    sourceCell: WorkspaceCell,
  ): WorkspaceColumn {
    const column: WorkspaceColumn = {
      cells: [emptyPaneMoveCell(sourceCell)],
      columnId: this.nextColumnId(),
      idealWidthSpec: { ...sourceColumn.idealWidthSpec },
      index: this.columns.length,
      planeIndex: cursor.row,
      ...(sourceColumn.previousProportionWidth === undefined
        ? {}
        : { previousProportionWidth: sourceColumn.previousProportionWidth }),
      slotIndex: cursor.column,
      widthSpec: { ...sourceColumn.widthSpec },
      ...(sourceColumn.widthOverride === undefined
        ? {}
        : { widthOverride: sourceColumn.widthOverride }),
    };
    this.columns.push(column);
    this.reindexColumns();
    return this.requireColumn(column.columnId);
  }

  createReservedBlankSplit(paneId: PaneId, direction: "up" | "down"): boolean {
    const source = this.locationForPane(paneId);
    const column = source ? this.columns[source.columnIndex] : undefined;
    const sourceCell = source ? column?.cells[source.rowIndex] : undefined;
    if (
      !source ||
      !column ||
      !sourceCell ||
      column.splitTree ||
      column.splitAxis === "horizontal"
    ) {
      return false;
    }
    const splitWeight = sourceCell.weight;
    column.cells[source.rowIndex] = {
      paneId,
      reserved: false,
      weight: splitWeight,
    };
    column.cells.splice(source.rowIndex + (direction === "down" ? 1 : 0), 0, {
      paneId: null,
      reserved: true,
      weight: splitWeight,
    });
    this.invalidateGeometryCache();
    return true;
  }

  insertPaneAsSplit(paneId: PaneId, direction: "left" | "right"): boolean {
    const insertion = this.paneSplitInsertion(paneId, direction);
    if (!insertion) {
      return false;
    }
    this.clearSourceCellAndPruneSplitTree(
      insertion.sourceColumn,
      insertion.sourceCell,
      paneId,
    );
    const splitCells: WorkspaceCell[] = [
      {
        paneId: insertion.targetCell.paneId,
        reserved: false,
        weight: insertion.targetCell.weight,
      },
      { paneId, reserved: false, weight: insertion.targetCell.weight },
    ];
    insertion.targetColumn.cells =
      direction === "left" ? splitCells.toReversed() : splitCells;
    this.movePaneStateToColumn(paneId, insertion.targetColumn.columnId);
    this.normalizeTransientCells(insertion.sourceColumn);
    this.removeEmptyColumns();
    return true;
  }

  private paneSplitInsertion(
    paneId: PaneId,
    direction: "left" | "right",
  ): PaneSplitInsertion | null {
    const source = this.locationForPane(paneId);
    const sourceColumn = source ? this.columns[source.columnIndex] : undefined;
    if (!source || !sourceColumn) {
      return null;
    }
    const targetColumn = this.columnsInPlane(source.planeIndex).find(
      (column) =>
        columnSlotIndex(column) ===
        columnSlotIndex(sourceColumn) + (direction === "left" ? -1 : 1),
    );
    const targetCell = targetColumn?.cells[0];
    const sourceCell = sourceColumn.cells[source.rowIndex];
    if (
      !sourceCell ||
      !targetColumn ||
      targetColumn.cells.length !== 1 ||
      !isOrdinaryOccupiedCell(targetCell)
    ) {
      return null;
    }
    return { sourceCell, sourceColumn, targetCell, targetColumn };
  }

  movePaneGroup(paneId: PaneId, direction: PaneMoveDirection): boolean {
    const source = this.locationForPane(paneId);
    const sourceColumn = source ? this.columns[source.columnIndex] : undefined;
    if (!source || !sourceColumn) {
      return false;
    }
    const targetColumn = this.adjacentGroupColumn(
      source,
      direction,
      sourceColumn,
    );
    const currentSource = this.requireColumn(sourceColumn.columnId);
    const currentTarget = this.requireColumn(targetColumn.columnId);
    if (currentSource.columnId === currentTarget.columnId) {
      return false;
    }
    [currentSource.cells, currentTarget.cells] = [
      currentTarget.cells,
      currentSource.cells,
    ];
    const sourceTree = currentSource.splitTree;
    const sourceAxis = currentSource.splitAxis;
    if (currentTarget.splitTree !== undefined) {
      currentSource.splitTree = currentTarget.splitTree;
    } else {
      delete currentSource.splitTree;
    }
    if (currentTarget.splitAxis !== undefined) {
      currentSource.splitAxis = currentTarget.splitAxis;
    } else {
      delete currentSource.splitAxis;
    }
    if (sourceTree !== undefined) {
      currentTarget.splitTree = sourceTree;
    } else {
      delete currentTarget.splitTree;
    }
    if (sourceAxis !== undefined) {
      currentTarget.splitAxis = sourceAxis;
    } else {
      delete currentTarget.splitAxis;
    }
    this.movePaneCellsToColumn(currentSource.cells, currentSource.columnId);
    this.movePaneCellsToColumn(currentTarget.cells, currentTarget.columnId);
    this.removeEmptyColumns();
    return true;
  }

  removeReservedBlankSplit(paneId: PaneId, direction: "up" | "down"): boolean {
    const source = this.locationForPane(paneId);
    const column = source ? this.columns[source.columnIndex] : undefined;
    if (!source || !column) {
      return false;
    }
    const targetIndex = source.rowIndex + (direction === "up" ? -1 : 1);
    const targetCell = column.cells[targetIndex];
    if (!targetCell?.reserved || targetCell.paneId !== null) {
      return false;
    }
    column.cells.splice(targetIndex, 1);
    this.normalizeTransientCells(column);
    return true;
  }

  private adjacentGroupColumn(
    source: PaneLocation,
    direction: PaneMoveDirection,
    sourceColumn: WorkspaceColumn,
  ): WorkspaceColumn {
    const sourceSlotIndex = columnSlotIndex(sourceColumn);
    const horizontal = isHorizontalDirection(direction);
    const step = direction === "left" || direction === "up" ? -1 : 1;
    const planeIndex = source.planeIndex + (horizontal ? 0 : step);
    const slotIndex = sourceSlotIndex + (horizontal ? step : 0);
    return (
      this.columnsInPlane(planeIndex).find(
        (column) => columnSlotIndex(column) === slotIndex,
      ) ??
      this.insertColumnInPlaneSlot(
        planeIndex,
        slotIndex,
        sourceColumn.widthSpec,
      )
    );
  }

  private movePaneCellsToColumn(
    cells: readonly WorkspaceCell[],
    columnId: ColumnId,
  ): void {
    for (const cell of cells) {
      if (cell.paneId) {
        this.movePaneStateToColumn(cell.paneId, columnId);
      }
    }
  }

  openPane(request: OpenPaneRequest): PaneId {
    const paneSurface = paneSurfaceForRequest(request);
    const targetColumn = request.columnId
      ? this.requireColumn(request.columnId)
      : this.insertColumnAfter(request.adjacentToColumnId, request.widthSpec);
    if (request.widthSpec) {
      targetColumn.widthSpec = { ...request.widthSpec };
      targetColumn.idealWidthSpec = { ...request.widthSpec };
      targetColumn.widthOverride = true;
    }
    const sequence = this.nextPaneSequence;
    this.nextPaneSequence += 1;
    const surfaceSequence = this.nextSurfaceSequence;
    this.nextSurfaceSequence += 1;
    const pane: WorkspacePane = {
      columnId: targetColumn.columnId,
      paneId: `workspace_pane_${sequence}`,
      sequence,
      subtitle: request.subtitle ?? "workspace surface",
      surfaceId: `workspace_surface_${surfaceSequence}`,
      title: request.title ?? `Pane ${String(sequence + 1).padStart(3, "0")}`,
      tone: request.tone ?? "slate",
      ...paneSurface,
    };
    this.paneById.set(pane.paneId, pane);
    const weight = normalizedPaneWeight(request.weight ?? 1);
    this.appendPaneCell(targetColumn, pane.paneId, { weight });
    if (targetColumn.splitTree) {
      targetColumn.splitTree = {
        axis: "vertical",
        children: [
          targetColumn.splitTree,
          { kind: "pane", paneId: pane.paneId, weight },
        ],
        kind: "split",
        weight: 1,
      };
    }
    return pane.paneId;
  }

  openPaneNearPane(
    paneId: PaneId,
    placement: PaneInsertionPlacement,
    request: OpenPaneRequest,
  ): PaneId {
    paneSurfaceForRequest(request);
    const source = this.locationForPane(paneId);
    if (!source) {
      return this.openPane(request);
    }
    if (placement === "right") {
      const columnId = this.insertAdjacentColumn(
        source,
        "right",
        request.widthSpec,
      ).columnId;
      return this.openPane({ ...request, columnId });
    }
    const sourceColumn = this.columns[source.columnIndex];
    const widthSpec = request.widthSpec ?? sourceColumn?.widthSpec;
    const targetPlaneIndex = this.insertPlaneBeside(
      source.planeIndex,
      placementToDirection(placement),
    );
    const columnId = this.insertColumnInPlaneSlot(
      targetPlaneIndex,
      sourceColumn ? columnSlotIndex(sourceColumn) : source.planeColumnIndex,
      widthSpec,
    ).columnId;
    return this.openPane({ ...request, columnId });
  }

  configurePane(paneId: PaneId, request: OpenPaneRequest): PaneId {
    const pane = this.paneById.get(paneId);
    if (!pane) {
      throw new Error(`unknown workspace pane ${paneId}`);
    }
    const paneSurface = paneSurfaceForRequest(request, pane);
    const surfaceSequence = this.nextSurfaceSequence;
    this.nextSurfaceSequence += 1;
    const sizing = this.cellSizingForPane(paneId);
    if (!sizing) {
      throw new Error(`unknown workspace pane sizing ${paneId}`);
    }
    this.paneById.set(paneId, {
      columnId: pane.columnId,
      paneId: pane.paneId,
      sequence: pane.sequence,
      subtitle: request.subtitle ?? pane.subtitle,
      surfaceId: `workspace_surface_${surfaceSequence}`,
      title: request.title ?? pane.title,
      tone: request.tone ?? pane.tone,
      ...paneSurface,
    });
    this.setCellSizingForPane(paneId, {
      ...sizing,
      weight: normalizedPaneWeight(request.weight ?? sizing.weight),
    });
    return paneId;
  }

  renderFrame(
    input: LayoutFrameInput,
    push: (item: PaneRenderItem) => void,
  ): void {
    if (
      this.columns.length === 0 ||
      input.viewport.width <= 0 ||
      input.viewport.height <= 0
    ) {
      return;
    }

    if (input.presentationMode === "overview") {
      this.renderOverviewFrame(input, push);
    } else {
      this.renderNormalFrame(input, push);
    }
  }

  reservedCellRenderItems(input: LayoutFrameInput): ReservedCellRenderItem[] {
    const items: ReservedCellRenderItem[] = [];
    if (
      !this.columns.some((column) =>
        column.cells.some((cell) => cell.paneId === null && cell.reserved),
      ) ||
      input.viewport.width <= 0 ||
      input.viewport.height <= 0
    ) {
      return items;
    }
    const push = () => undefined;
    if (input.presentationMode === "overview") {
      this.renderOverviewFrame(input, push, (item) => items.push(item));
    } else {
      this.renderNormalFrame(input, push, (item) => items.push(item));
    }
    return items;
  }

  gridCellBox(
    cursor: WorkspaceGridCursor,
    viewport: Rect,
    maximizedPaneId: PaneId | null = null,
    origin?: WorkspaceGridOrigin,
  ): WorkspaceGridCellBox {
    const normalizedCursor = normalizeWorkspaceGridCursor(
      { columns: this.columns },
      cursor,
    );
    const geometryOrigin = origin ?? this.gridGeometryOrigin(normalizedCursor);
    const geometry = this.columnGeometry(
      viewport,
      maximizedPaneId,
      this.scene.columnGap,
      this.options.allowResizedPanesToOverflowViewport ?? false,
      gridColumnRangeAt(geometryOrigin.column),
    );
    return this.gridCellBoxForGeometry({
      cursor: normalizedCursor,
      geometry,
      inlineOffset: this.compactInlinePadding(viewport.width),
      maximizedPaneId,
      rowGeometry: this.normalGridRowGeometry(
        viewport,
        maximizedPaneId,
        geometry,
        gridRowRangeAt(geometryOrigin.row),
      ),
      viewport,
    });
  }

  paneWorldBoxes(
    viewport: Rect,
    maximizedPaneId: PaneId | null = null,
    origin?: WorkspaceGridOrigin,
  ): readonly PaneWorldBox[] {
    return this.resolvePaneWorldBoxes(viewport, maximizedPaneId, origin);
  }

  gridCursorRenderItem(input: LayoutFrameInput): WorkspaceGridCursorRenderItem {
    const cursor = normalizeWorkspaceGridCursor(
      { columns: this.columns },
      input.cursor ?? { column: 0, row: 0, split: 0 },
    );
    if (input.presentationMode === "overview") {
      return this.overviewGridCursorRenderItem(cursor, input);
    }
    const geometry = this.columnGeometry(
      input.viewport,
      input.maximizedPaneId,
      this.scene.columnGap,
      this.options.allowResizedPanesToOverflowViewport ?? false,
      gridColumnRangeAt(Math.floor(input.scrollColumn)),
    );
    const rowGeometry = this.normalGridRowGeometry(
      input.viewport,
      input.maximizedPaneId,
      geometry,
      gridRowRangeAt(Math.floor(input.scrollRow)),
    );
    const cell = this.gridCellBoxForGeometry({
      cursor,
      geometry,
      inlineOffset: this.compactInlinePadding(input.viewport.width),
      maximizedPaneId: input.maximizedPaneId,
      rowGeometry,
      viewport: input.viewport,
    });
    const scrollColumn = input.scrollColumn;
    const horizontalPan =
      scrollOffsetForGridColumn(scrollColumn, geometry) +
      finiteFrameValue(input.horizontalAnchorOffset);
    const verticalPan =
      scrollOffsetForGridRow(input.scrollRow, rowGeometry) +
      finiteFrameValue(input.verticalAnchorOffset);
    return {
      cursor: cell.cursor,
      height: cell.height,
      kind: cell.kind,
      paneId: cell.paneId,
      presentationMode: input.presentationMode,
      scale: 1,
      structural: cell.structural,
      width: cell.width,
      x: input.viewport.x + cell.x - horizontalPan,
      y: cell.y - verticalPan,
    };
  }

  gridCameraTarget(
    cursor: WorkspaceGridCursor,
    viewport: Rect,
    focusAnchor: WorkspaceFocusAnchor,
    maximizedPaneId: PaneId | null = null,
    reveal?: FocusReveal,
  ): WorkspaceGridCameraTarget {
    const normalizedCursor = normalizeWorkspaceGridCursor(
      { columns: this.columns },
      cursor,
    );
    const columnGeometry = this.columnGeometry(
      viewport,
      maximizedPaneId,
      this.scene.columnGap,
      this.options.allowResizedPanesToOverflowViewport ?? false,
      gridColumnRangeAt(normalizedCursor.column),
    );
    const rowGeometry = this.normalGridRowGeometry(
      viewport,
      maximizedPaneId,
      columnGeometry,
      gridRowRangeAt(normalizedCursor.row),
    );
    const inlinePadding = this.compactInlinePadding(viewport.width);
    const box = this.gridCellBoxForGeometry({
      cursor: normalizedCursor,
      geometry: columnGeometry,
      inlineOffset: inlinePadding,
      maximizedPaneId,
      rowGeometry,
      viewport,
    });
    const scrollColumn = normalizedCursor.column;
    const columnLeft =
      inlinePadding + scrollOffsetForGridColumn(scrollColumn, columnGeometry);
    const columnWidth = columnGeometry.gridWidthForColumn(scrollColumn);
    const horizontalAnchorOffset =
      focusAnchor === "center"
        ? Math.min(
            Math.max(
              columnLeft + columnWidth / 2 - viewport.width / 2,
              box.x + box.width - viewport.width,
            ),
            box.x,
          ) - scrollOffsetForGridColumn(scrollColumn, columnGeometry)
        : 0;
    const verticalAnchorOffset =
      focusAnchor !== "center" && this.compactLayout
        ? box.y - this.renderScene().padding
        : focusAnchor === "top-left"
          ? Math.max(
              0,
              box.y -
                rowGeometry.gridOffsetForRow(normalizedCursor.row) +
                box.height +
                this.scenePadding() -
                viewport.height,
            )
          : this.centeredGridCellOffset(box, viewport.height, (split) =>
              this.gridCellBoxForGeometry({
                cursor: { ...normalizedCursor, split },
                geometry: columnGeometry,
                inlineOffset: inlinePadding,
                maximizedPaneId,
                rowGeometry,
                viewport,
              }),
            );
    const anchorTarget: WorkspaceGridCameraTarget = {
      horizontalAnchorOffset,
      scrollColumn,
      scrollRow: normalizedCursor.row,
      verticalAnchorOffset,
    };
    if (reveal) {
      return focusRevealTarget(
        reveal,
        box,
        focusBounds(reveal, viewport, inlinePadding, this.scenePadding()),
        columnGeometry,
        rowGeometry,
        anchorTarget,
      );
    }
    return anchorTarget;
  }

  renamePane(paneId: PaneId, title: string): boolean {
    const pane = this.paneById.get(paneId);
    const normalizedTitle = title.trim();
    if (
      !pane ||
      normalizedTitle.length === 0 ||
      pane.title === normalizedTitle
    ) {
      return false;
    }
    this.paneById.set(paneId, {
      ...pane,
      title: normalizedTitle,
    });
    return true;
  }

  private overviewGridCursorRenderItem(
    cursor: WorkspaceGridCursor,
    input: LayoutFrameInput,
  ): WorkspaceGridCursorRenderItem {
    const context = this.overviewLayoutContext({ ...input, cursor });
    const metrics = overviewLayoutGeometry(context);
    const cell = this.gridCellBoxForGeometry({
      cursor,
      geometry: context.geometry,
      inlineOffset: 0,
      maximizedPaneId: input.maximizedPaneId,
      rowGeometry: metrics.planeGeometry,
      viewport: input.viewport,
    });
    const xOffset =
      metrics.baseXOffset -
      clamp(finiteFrameValue(input.overviewPanX), 0, metrics.maxPanX) +
      finiteFrameValue(input.overviewFollowOffsetX);
    const yOffset =
      metrics.baseYOffset -
      clamp(finiteFrameValue(input.overviewPanY), 0, metrics.maxPanY) +
      finiteFrameValue(input.overviewFollowOffsetY);
    return {
      cursor: cell.cursor,
      height: cell.height,
      kind: cell.kind,
      paneId: cell.paneId,
      presentationMode: input.presentationMode,
      scale: metrics.scale,
      structural: cell.structural,
      width: cell.width,
      x: xOffset + cell.x * metrics.scale,
      y: yOffset + cell.y * metrics.scale,
    };
  }

  private centeredGridCellOffset(
    box: WorkspaceGridCellBox,
    viewportHeight: number,
    splitBox: (split: number) => WorkspaceGridCellBox,
  ): number {
    const column = box.columnId
      ? this.columns.find((candidate) => candidate.columnId === box.columnId)
      : undefined;
    const splits = column
      ? paneCellsForColumn(column, this.paneById).length
      : 1;
    const own = box.y + box.height / 2 - viewportHeight / 2;
    if (splits < 2 || box.height >= viewportHeight) {
      return own;
    }
    let minY = Number.POSITIVE_INFINITY;
    let maxBottom = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < splits; index += 1) {
      const entry = splitBox(index);
      minY = Math.min(minY, entry.y);
      maxBottom = Math.max(maxBottom, entry.y + entry.height);
    }
    const centered = (minY + maxBottom) / 2 - viewportHeight / 2;
    return Math.min(
      Math.max(centered, box.y + box.height - viewportHeight),
      box.y,
    );
  }

  private gridCellBoxForGeometry({
    cursor,
    geometry,
    inlineOffset,
    maximizedPaneId,
    rowGeometry,
    viewport,
  }: {
    cursor: WorkspaceGridCursor;
    geometry: ColumnGeometry;
    inlineOffset: number;
    maximizedPaneId: PaneId | null;
    rowGeometry: GridRowGeometry;
    viewport: Rect;
  }): WorkspaceGridCellBox {
    const scene = this.renderScene();
    const column = this.columns.find(
      (candidate) =>
        candidate.planeIndex === cursor.row &&
        columnSlotIndex(candidate) === cursor.column,
    );
    const width = geometry.gridWidthForColumn(cursor.column);
    const x = inlineOffset + geometry.gridOffsetForColumn(cursor.column);
    const y = rowGeometry.gridOffsetForRow(cursor.row) + scene.padding;
    const logicalRowHeight = Math.max(
      1,
      rowGeometry.gridHeightForRow(cursor.row) - scene.padding * 2,
    );
    if (!column) {
      return {
        columnId: null,
        cursor,
        height: logicalRowHeight,
        kind: "empty",
        paneId: null,
        structural: false,
        width,
        x,
        y,
      };
    }
    const cells = paneCellsForColumn(column, this.paneById);
    const tree = effectiveSplitTree(column);
    const cell = cells[cursor.split];
    const paneId = cell?.paneId ?? null;
    if (tree && cells.length > 1 && paneId) {
      const cellHeight = Math.max(
        42,
        ...cells.map(
          (entry) =>
            paneHeightsForColumn(
              [entry],
              this.availablePaneHeight(viewport.height),
              0,
              {
                fullSizePanes: this.compactLayout,
                maximizedPaneId,
                sizing: { configuration: scene, columnWidth: width },
              },
            )[0] ?? logicalRowHeight,
        ),
      );
      const rect = layoutSplitTree(
        tree,
        { x: 0, y: 0, width, height: cellHeight },
        scene.columnGap,
        scene.rowGap,
      ).get(paneId);
      if (rect) {
        return {
          columnId: column.columnId,
          cursor,
          height: rect.height,
          kind: "occupied",
          paneId,
          structural: true,
          width: rect.width,
          x: x + rect.x,
          y: y + rect.y,
        };
      }
    }
    const totalGap = scene.rowGap * Math.max(0, cells.length - 1);
    const heights = paneHeightsForColumn(
      cells,
      this.availablePaneHeight(viewport.height),
      totalGap,
      {
        fullSizePanes: this.compactLayout,
        maximizedPaneId,
        sizing: { configuration: scene, columnWidth: width },
      },
    );
    const height = heights[cursor.split] ?? logicalRowHeight;
    const splitOffset = cells
      .slice(0, cursor.split)
      .reduce(
        (offset, _cell, index) => offset + (heights[index] ?? 0) + scene.rowGap,
        0,
      );
    return {
      columnId: column.columnId,
      cursor,
      height,
      kind: paneId ? "occupied" : cell?.reserved ? "reserved" : "empty",
      paneId,
      structural: true,
      width,
      x,
      y: y + splitOffset,
    };
  }

  private renderNormalFrame(
    input: LayoutFrameInput,
    push: (item: PaneRenderItem) => void,
    pushReservedCell?: (item: ReservedCellRenderItem) => void,
  ): void {
    renderNormalLayoutFrame({
      availableHeight: this.availablePaneHeight(input.viewport.height),
      columns: this.columns,
      fullSizePanes: this.compactLayout,
      geometry: this.columnGeometry(
        input.viewport,
        input.maximizedPaneId,
        this.scene.columnGap,
        this.options.allowResizedPanesToOverflowViewport ?? false,
        gridColumnRangeAt(Math.floor(input.scrollColumn)),
      ),
      inlinePadding: this.compactInlinePadding(input.viewport.width),
      input,
      paneById: this.paneById,
      planeIndexes: this.planeIndexes(),
      push,
      pushReservedCell,
      scene: this.renderScene(),
    });
  }

  splitPane(paneId: PaneId, direction: PaneDirection, viewport?: Rect): PaneId {
    const source = this.locationForPane(paneId);
    if (!source) {
      return this.openPane({});
    }
    if (isHorizontalDirection(direction)) {
      const columnId = this.insertAdjacentColumn(source, direction).columnId;
      return this.openPane({ columnId });
    }
    const column = this.columns[source.columnIndex]!;
    const heights =
      viewport && this.options.keepHeightWhenSplitting
        ? this.fixFlexibleColumnHeights(column, viewport)
        : undefined;
    const createdPaneId = this.openPane({
      columnId: column.columnId,
    });
    this.insertPaneBesideSource(createdPaneId, source, direction);
    if (column.splitTree) {
      const withoutCreated = removeSplitTreeLeaf(column.splitTree, createdPaneId);
      if (withoutCreated) {
        const insertBeside = (node: WorkspaceSplitNode): WorkspaceSplitNode => {
          if (node.kind === "pane") {
            if (node.paneId !== paneId) return node;
            const added: WorkspaceSplitNode = { kind: "pane", paneId: createdPaneId, weight: 1 };
            return {
              kind: "split",
              axis: "vertical",
              weight: node.weight,
              children:
                direction === "up"
                  ? [added, { ...node, weight: 1 }]
                  : [{ ...node, weight: 1 }, added],
            };
          }
          if (node.axis === "vertical") {
            const idx = node.children.findIndex(
              (child) => child.kind === "pane" && child.paneId === paneId,
            );
            if (idx >= 0) {
              const targetChild = node.children[idx]!;
              const added: WorkspaceSplitNode = {
                kind: "pane",
                paneId: createdPaneId,
                weight: targetChild.weight,
              };
              const nextChildren = [...node.children];
              nextChildren.splice(direction === "up" ? idx : idx + 1, 0, added);
              return { ...node, children: nextChildren };
            }
          }
          return { ...node, children: node.children.map(insertBeside) };
        };
        const updated = insertBeside(withoutCreated);
        if (updated.kind === "split") {
          column.splitTree = updated;
        }
      }
    }
    if (viewport && heights) {
      const [upper, lower] =
        direction === "up" ? [createdPaneId, paneId] : [paneId, createdPaneId];
      this.keepSplitWithinHeight(
        upper,
        lower,
        heights[source.rowIndex]!,
        viewport,
      );
    }
    return createdPaneId;
  }

  splitPaneToPlane(paneId: PaneId, direction: "up" | "down"): PaneId {
    return this.openPaneNearPane(
      paneId,
      direction === "up" ? "above" : "below",
      {},
    );
  }
}

function focusBounds(
  { camera, placement }: FocusReveal,
  viewport: Rect,
  inlinePadding: number,
  blockPadding: number,
) {
  const nearestX =
    placement === "nearest" ||
    (typeof camera !== "string" && camera.x === "if-needed");
  const nearestY =
    placement === "nearest" ||
    (typeof camera !== "string" && camera.y === "if-needed");
  const left = nearestX ? inlinePadding : 0;
  const top = nearestY ? blockPadding : 0;
  return {
    left,
    top,
    right: viewport.width - left,
    bottom: viewport.height - top,
  };
}

const focusRevealTolerancePx = 1;

function focusRevealTarget(
  { current, camera, placement, vertical }: FocusReveal,
  box: WorkspaceGridCellBox,
  bounds: ReturnType<typeof focusBounds>,
  columns: ColumnGeometry,
  rows: GridRowGeometry,
  anchorTarget: WorkspaceGridCameraTarget,
): WorkspaceGridCameraTarget {
  const x =
    box.x -
    scrollOffsetForGridColumn(current.scrollColumn, columns) -
    current.horizontalAnchorOffset;
  const y =
    box.y -
    scrollOffsetForGridRow(current.scrollRow, rows) -
    current.verticalAnchorOffset;
  const { left, top } = bounds;
  const right = bounds.right - box.width;
  const bottom = bounds.bottom - box.height;
  const clippedX =
    x < left - focusRevealTolerancePx || x > right + focusRevealTolerancePx;
  const clippedY =
    y < top - focusRevealTolerancePx || y > bottom + focusRevealTolerancePx;
  const cameraX = typeof camera === "string" ? camera : camera.x;
  const cameraY = typeof camera === "string" ? camera : camera.y;
  const keepX = !clippedX && cameraX === "if-needed";
  const keepY = !clippedY && cameraY === "if-needed";
  if (keepX && keepY) {
    return current;
  }
  const nearest = nearestCameraTarget(current, box, {
    x: !keepX && (clippedX || (cameraX === "always" && !vertical)),
    y: !keepY && (clippedY || (cameraY === "always" && vertical)),
    left: nearestEdge(x, left, right),
    top: nearestEdge(y, top, bottom),
  });
  const useNearestX =
    placement === "nearest" ||
    (typeof camera !== "string" && camera.x === "if-needed");
  const useNearestY =
    placement === "nearest" ||
    (typeof camera !== "string" && camera.y === "if-needed");
  const resolveX = keepX
    ? {
        scrollColumn: current.scrollColumn,
        horizontalAnchorOffset: current.horizontalAnchorOffset,
      }
    : !useNearestX
      ? {
          scrollColumn: anchorTarget.scrollColumn,
          horizontalAnchorOffset: anchorTarget.horizontalAnchorOffset,
        }
      : {
          scrollColumn: nearest.scrollColumn,
          horizontalAnchorOffset: nearest.horizontalAnchorOffset,
        };
  const resolveY = keepY
    ? {
        scrollRow: current.scrollRow,
        verticalAnchorOffset: current.verticalAnchorOffset,
      }
    : !useNearestY
      ? {
          scrollRow: anchorTarget.scrollRow,
          verticalAnchorOffset: anchorTarget.verticalAnchorOffset,
        }
      : {
          scrollRow: nearest.scrollRow,
          verticalAnchorOffset: nearest.verticalAnchorOffset,
        };
  return {
    ...resolveX,
    ...resolveY,
  };
}

function nearestCameraTarget(
  current: WorkspaceGridCameraTarget,
  box: WorkspaceGridCellBox,
  move: { x: boolean; y: boolean; left: number; top: number },
): WorkspaceGridCameraTarget {
  return {
    scrollColumn: move.x ? box.cursor.column : current.scrollColumn,
    horizontalAnchorOffset: move.x
      ? box.x - move.left
      : current.horizontalAnchorOffset,
    scrollRow: move.y ? box.cursor.row : current.scrollRow,
    verticalAnchorOffset: move.y
      ? box.y - move.top
      : current.verticalAnchorOffset,
  };
}

function nearestEdge(position: number, start: number, end: number): number {
  return Math.abs(position - start) <= Math.abs(position - end) ? start : end;
}

const floatingOriginChunkSize = 1_048_576;

function floatingGridOrigin(cursor: WorkspaceGridCursor): WorkspaceGridOrigin {
  return {
    column: floatingCoordinateOrigin(cursor.column),
    row: floatingCoordinateOrigin(cursor.row),
  };
}

function floatingCoordinateOrigin(coordinate: number): number {
  return (
    Math.trunc(coordinate / floatingOriginChunkSize) * floatingOriginChunkSize
  );
}
