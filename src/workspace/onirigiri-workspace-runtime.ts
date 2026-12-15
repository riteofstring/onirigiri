import { useRef } from "react";

import { WorkspaceLikeLayoutEngine } from "../layout/layout-engine.js";
import { WorkspaceLayoutStore } from "../state/layout-store.js";
import type { ResolvedOnirigiriWorkspaceProps } from "./onirigiri-workspace-props.js";
import { PanePresentationEngine } from "../presentation/pane-presentation-engine.js";
import { createWorkspaceScene } from "./workspace-scene.js";
import { WorkspaceGridCursorPresentation } from "./workspace-grid-cursor-presentation.js";
import { WorkspaceWorldPresentation } from "../presentation/workspace-world-presentation.js";
import { WorkspaceMinimapPresentation } from "../presentation/workspace-minimap-presentation.js";

export interface OnirigiriRuntime {
  cursorPresentation: WorkspaceGridCursorPresentation;
  engine: WorkspaceLikeLayoutEngine;
  minimapPresentation: WorkspaceMinimapPresentation;
  presentation: PanePresentationEngine;
  store: WorkspaceLayoutStore;
  worldPresentation: WorkspaceWorldPresentation;
}

export function useOnirigiriRuntime(
  options: ResolvedOnirigiriWorkspaceProps,
): OnirigiriRuntime {
  const runtimeRef = useRef<OnirigiriRuntime | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createOnirigiriRuntime(options);
  }
  return runtimeRef.current;
}

function createOnirigiriRuntime({
  allowResizedPanesToOverflowViewport,
  cameraModes,
  cursorRunway,
  focusAnchor,
  gridAxes,
  initialLayout,
  initialPanes,
  keepHeightWhenSplitting,
  overviewCardMaxWidthPx,
  overviewCardMinWidthPx,
  paneLimits,
  paneDefaults,
  paneTypeDefaults,
  workspaceId,
}: ResolvedOnirigiriWorkspaceProps): OnirigiriRuntime {
  const { cursor, scene } = createWorkspaceScene({
    gridAxes,
    id: workspaceId,
    initialLayout,
    panes: initialPanes,
    paneDefaults,
    paneTypeDefaults,
  });
  const engine = new WorkspaceLikeLayoutEngine(scene, {
    allowResizedPanesToOverflowViewport,
    keepHeightWhenSplitting,
    overviewCardMaxWidthPx,
    overviewCardMinWidthPx,
  });
  return {
    cursorPresentation: new WorkspaceGridCursorPresentation(),
    engine,
    minimapPresentation: new WorkspaceMinimapPresentation(),
    presentation: new PanePresentationEngine(),
    store: new WorkspaceLayoutStore(engine, scene, cursor, {
      cursorRunway,
      initialCameraModes: cameraModes,
      initialFocusAnchor: focusAnchor,
      paneLimits,
    }),
    worldPresentation: new WorkspaceWorldPresentation(),
  };
}
