import { useCallback, useImperativeHandle } from "react";

import { workspaceChromeFocusedPaneId } from "../input/workspace-shortcut-runtime.js";
import { paneSizingTargets } from "../layout/pane-sizing.js";
import type { PaneId, PaneSizeTarget, PaneSizingMode, Rect } from "../types.js";
import { useOnirigiriRuntime } from "./onirigiri-workspace-runtime.js";
import type {
  OnirigiriWorkspaceHandle,
  OnirigiriWorkspaceProps,
} from "./onirigiri-workspace-types.js";
import { serializeWorkspaceLayout } from "./workspace-scene.js";

import type { ForwardedRef } from "react";
import type { PanePictures } from "../pictures/pane-pictures.js";

export function useOnirigiriWorkspaceCommands({
  closeHandlerRef,
  forwardedRef,
  pendingChromeFocusPaneIdRef,
  pictures,
  runtime,
  viewport,
  workspaceRef,
}: {
  closeHandlerRef: { current: OnirigiriWorkspaceProps["onPaneClose"] };
  forwardedRef: ForwardedRef<OnirigiriWorkspaceHandle>;
  pendingChromeFocusPaneIdRef: { current: PaneId | null };
  pictures: PanePictures;
  runtime: ReturnType<typeof useOnirigiriRuntime>;
  viewport: Rect;
  workspaceRef: { current: HTMLDivElement | null };
}) {
  const closePane = useCallback(
    async (paneId: PaneId): Promise<boolean> => {
      const pane = runtime.store.toScene().paneById.get(paneId);
      if (!pane) {
        return false;
      }
      const accepted = (await closeHandlerRef.current?.(pane)) ?? true;
      if (!accepted) {
        return false;
      }
      const chromePaneId = workspaceChromeFocusedPaneId(workspaceRef.current);
      runtime.store.closePaneOrClearLastPane(paneId);
      if (chromePaneId) {
        pendingChromeFocusPaneIdRef.current = runtime.store.focusedPaneId();
      }
      return true;
    },
    [closeHandlerRef, pendingChromeFocusPaneIdRef, runtime, workspaceRef],
  );

  const runSplit = useCallback(
    (create: () => PaneId) => {
      const chromePaneId = workspaceChromeFocusedPaneId(workspaceRef.current);
      const createdPaneId = create();
      if (chromePaneId) pendingChromeFocusPaneIdRef.current = createdPaneId;
      return createdPaneId;
    },
    [pendingChromeFocusPaneIdRef, workspaceRef],
  );

  const resizePanes = useCallback(
    (mode: PaneSizingMode) => {
      if (mode === "default") {
        runtime.store.resetWorkspaceSizing(viewport);
        return;
      }
      const snapshot = runtime.store.getSnapshot();
      const currentSizes: PaneSizeTarget[] = [];
      runtime.engine.renderFrame(
        {
          cursor: snapshot.cursor,
          focusedPaneId: snapshot.focusedPaneId,
          maximizedPaneId: null,
          movementPhase: "idle",
          presentationMode: "normal",
          renderAllColumns: true,
          scrollColumn: snapshot.scrollColumn,
          scrollRow: snapshot.scrollRow,
          verticalAnchorOffset: snapshot.verticalAnchorOffset,
          viewport,
        },
        (item) =>
          currentSizes.push({
            heightPx: item.height,
            paneId: item.paneId,
            widthPx: item.width,
          }),
      );
      runtime.store.resizePanes(
        paneSizingTargets({
          currentSizes,
          mode,
          scene: runtime.store.toScene(),
          viewport,
          workspace: workspaceRef.current,
        }),
        viewport,
        mode,
      );
    },
    [runtime, viewport, workspaceRef],
  );

  useImperativeHandle(forwardedRef, (): OnirigiriWorkspaceHandle => {
    const { store } = runtime;
    return {
      closePane,
      configurePane: (paneId, request) => store.configurePane(paneId, request),
      focusPane: (paneId, options) =>
        options?.exitOverview &&
        store.getSnapshot().presentationMode === "overview"
          ? store.focusOverviewPane(paneId, viewport)
          : store.focusPane(paneId),
      returnHome: () => store.returnHome(viewport),
      focus: (direction) => store.moveFocus(direction, viewport),
      focusColumn: (edge) => store.focusColumn(edge, viewport),
      getLayout: () =>
        serializeWorkspaceLayout(store.toScene(), store.getSnapshot().cursor),
      getOverlayHosts: () => {
        const root = workspaceRef.current;
        return {
          stage: root?.querySelector<HTMLElement>('[data-onirigiri-slot="stage"]') ?? null,
          worldSurface:
            root?.querySelector<HTMLElement>('[data-onirigiri-world-surface="true"]') ?? null,
          minimap: root?.querySelector<HTMLElement>('[data-onirigiri-slot="minimap"]') ?? null,
        };
      },
      getPaneElement: (paneId) => {
        const root = workspaceRef.current;
        if (!root) return null;
        for (const el of root.querySelectorAll<HTMLElement>('[data-onirigiri-slot="pane"]')) {
          if (el.dataset.onirigiriPaneId === paneId) return el;
        }
        return null;
      },
      getScene: () => store.toScene(),
      getSnapshot: () => store.getSnapshot(),
      openPane: (request) => store.openPane(request),
      openPaneNear: (paneId, placement, request) =>
        store.openPaneNear(paneId, placement, request),
      movePane: (direction) => store.moveFocusedPane(direction),
      movePaneGroup: (direction) => store.moveSelectedPaneGroup(direction),
      renamePane: (paneId, title) => store.renamePane(paneId, title),
      insertPaneAsSplit: (direction) =>
        store.insertFocusedPaneAsSplit(direction),
      createReservedBlankSplit: (direction) =>
        store.createFocusedReservedBlankSplit(direction),
      removeReservedBlankSplit: (direction) =>
        store.removeFocusedReservedBlankSplit(direction),
      getCaptureStatus: pictures.getStatus,
      getPanePresentationState: pictures.getPresentation,
      refreshPanePictures: pictures.refresh,
      restoreLayout: (layout, options) => store.restoreLayout(layout, options),
      selectPaneGroup: () => store.selectFocusedPaneGroup(),
      clearPaneRearrangementGroup: () => store.clearPaneRearrangementGroup(),
      resizePanes,
      setFocusAnchor: (anchor) => store.setFocusAnchor(anchor, viewport),
      splitPane: (paneId, direction) =>
        runSplit(() => store.splitPane(paneId, direction)),
      splitPaneToPlane: (paneId, direction) =>
        runSplit(() => store.splitPaneToPlane(paneId, direction)),
      togglePaneMaximized: (paneId) => store.togglePaneMaximized(paneId),
      toggleOverview: () => store.toggleOverviewMode(),
    };
  }, [closePane, pictures, resizePanes, runSplit, runtime, viewport]);

  return closePane;
}
