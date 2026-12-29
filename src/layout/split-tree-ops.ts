import type { PaneId, WorkspaceColumn, WorkspaceSplitNode } from "../types.js";

export type SplitInsertPosition = "above" | "below" | "left" | "right";

export function splitTreeForColumn(
  column: Pick<WorkspaceColumn, "cells" | "splitAxis" | "splitTree">,
): WorkspaceSplitNode | null {
  if (column.splitTree) {
    return column.splitTree;
  }
  const leaves: WorkspaceSplitNode[] = [];
  for (const cell of column.cells) {
    if (cell.paneId !== null) {
      leaves.push({ kind: "pane", paneId: cell.paneId, weight: cell.weight });
    }
  }
  if (leaves.length === 0) {
    return null;
  }
  if (leaves.length === 1) {
    return leaves[0]!;
  }
  return {
    kind: "split",
    axis: column.splitAxis === "horizontal" ? "horizontal" : "vertical",
    weight: 1,
    children: leaves,
  };
}

export function insertPaneIntoSplitTree(
  node: WorkspaceSplitNode,
  anchorPaneId: PaneId,
  paneId: PaneId,
  position: SplitInsertPosition,
): WorkspaceSplitNode {
  const axis = position === "left" || position === "right" ? "horizontal" : "vertical";
  const after = position === "below" || position === "right";
  if (node.kind === "pane") {
    if (node.paneId !== anchorPaneId) {
      return node;
    }
    const inserted: WorkspaceSplitNode = { kind: "pane", paneId, weight: 1 };
    const anchorLeaf: WorkspaceSplitNode = { ...node, weight: 1 };
    return {
      kind: "split",
      axis,
      weight: node.weight,
      children: after ? [anchorLeaf, inserted] : [inserted, anchorLeaf],
    };
  }
  if (node.axis === axis) {
    const directIndex = node.children.findIndex(
      (child) => child.kind === "pane" && child.paneId === anchorPaneId,
    );
    if (directIndex !== -1) {
      const target = node.children[directIndex]!;
      const children = [...node.children];
      children.splice(after ? directIndex + 1 : directIndex, 0, {
        kind: "pane",
        paneId,
        weight: target.weight,
      });
      return { ...node, children };
    }
  }
  let changed = false;
  const children = node.children.map((child) => {
    const next = insertPaneIntoSplitTree(child, anchorPaneId, paneId, position);
    if (next !== child) {
      changed = true;
    }
    return next;
  });
  return changed ? { ...node, children } : node;
}

export function pruneSplitTree(
  node: WorkspaceSplitNode,
  livePaneIds: ReadonlySet<PaneId>,
): WorkspaceSplitNode | null {
  if (node.kind === "pane") {
    return livePaneIds.has(node.paneId) ? node : null;
  }
  const children: WorkspaceSplitNode[] = [];
  for (const child of node.children) {
    const pruned = pruneSplitTree(child, livePaneIds);
    if (pruned) {
      children.push(pruned);
    }
  }
  if (children.length === 0) {
    return null;
  }
  if (children.length === 1) {
    return { ...children[0]!, weight: node.weight };
  }
  return { ...node, children };
}

export function replacePaneInSplitTree(
  node: WorkspaceSplitNode,
  fromPaneId: PaneId,
  toPaneId: PaneId,
): WorkspaceSplitNode {
  if (node.kind === "pane") {
    return node.paneId === fromPaneId ? { ...node, paneId: toPaneId } : node;
  }
  let changed = false;
  const children = node.children.map((child) => {
    const next = replacePaneInSplitTree(child, fromPaneId, toPaneId);
    if (next !== child) {
      changed = true;
    }
    return next;
  });
  return changed ? { ...node, children } : node;
}

export function splitTreeLeafWeights(
  node: WorkspaceSplitNode | null,
): ReadonlyMap<PaneId, number> {
  const weights = new Map<PaneId, number>();
  if (!node) {
    return weights;
  }
  const visit = (current: WorkspaceSplitNode): void => {
    if (current.kind === "pane") {
      weights.set(current.paneId, current.weight);
      return;
    }
    for (const child of current.children) {
      visit(child);
    }
  };
  visit(node);
  return weights;
}

export function splitTreeMetadata(
  tree: WorkspaceSplitNode | null,
): Pick<WorkspaceColumn, "splitAxis" | "splitTree"> {
  if (!tree || tree.kind === "pane") {
    return {};
  }
  if (
    tree.axis === "vertical" &&
    tree.children.every((child) => child.kind === "pane")
  ) {
    return {};
  }
  if (
    tree.axis === "horizontal" &&
    tree.children.every((child) => child.kind === "pane")
  ) {
    return { splitAxis: "horizontal", splitTree: tree };
  }
  return { splitTree: tree };
}
