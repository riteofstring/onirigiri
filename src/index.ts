export {
  defineOnirigiriChromeComponents,
  defineOnirigiriClassNames,
  defineOnirigiriStyles,
} from "./styles/onirigiri-styling.js";
export type {
  OnirigiriChromeButtonProps,
  OnirigiriChromeComponents,
  OnirigiriPaneActionButtonProps,
  OnirigiriPaneActionDescriptor,
  OnirigiriPaneActionId,
  OnirigiriSlotClassNames,
  OnirigiriSlotStyles,
  OnirigiriWorkspaceControlButtonProps,
  OnirigiriWorkspaceControlDescriptor,
  OnirigiriWorkspaceControlId,
} from "./styles/onirigiri-styling.js";
export {
  defineOnirigiriTheme,
  onirigiriStyleIdentityAttributes,
  onirigiriStyleSlots,
  onirigiriStyleStateAttributes,
  onirigiriStylingContract,
  onirigiriThemeTokenGroups,
  onirigiriThemeTokenNames,
} from "./styles/onirigiri-theme.js";
export type {
  OnirigiriStyleIdentityAttribute,
  OnirigiriStyleSlot,
  OnirigiriStyleStateAttribute,
  OnirigiriThemeTokenGroup,
  OnirigiriThemeTokenName,
  OnirigiriThemeTokens,
  OnirigiriWorkspaceStyle,
} from "./styles/onirigiri-theme.js";
export type {
  OnirigiriFocusPaneOptions,
  OnirigiriLayoutChangeKind,
  OnirigiriLayoutChangeMetadata,
  OnirigiriMinimapCorner,
  OnirigiriMinimapPlacement,
  OnirigiriPaneRenderState,
  OnirigiriPaneRenderer,
  OnirigiriOverlayHosts,
  OnirigiriWorkspaceHandle,
  OnirigiriWorkspaceProps,
} from "./workspace/onirigiri-workspace-types.js";
export { OnirigiriWorkspace } from "./workspace/OnirigiriWorkspace.js";
export { onirigiriPaneHref } from "./workspace/onirigiri-pane-link.js";
export type {
  OnirigiriPaneHrefOptions,
  OnirigiriPaneLinkHistory,
  OnirigiriPaneLinkOptions,
} from "./workspace/onirigiri-pane-link.js";

export { WorkspaceLikeLayoutEngine as OnirigiriLayoutEngine } from "./layout/layout-engine.js";
export {
  insertPaneIntoSplitTree,
  pruneSplitTree,
  replacePaneInSplitTree,
  splitTreeForColumn,
  splitTreeLeafWeights,
  splitTreeMetadata,
  type SplitInsertPosition,
} from "./layout/split-tree-ops.js";
export { WorkspaceLayoutStore as OnirigiriLayoutStore } from "./state/layout-store.js";
export {
  assertOnirigiriLayout,
  createWorkspaceScene,
  serializeWorkspaceLayout,
} from "./workspace/workspace-scene.js";
export {
  defaultOnirigiriShortcuts,
  formatOnirigiriShortcut,
  getOnirigiriShortcutBindings,
} from "./input/workspace-shortcuts.js";
export {
  defaultPaneResizeEdges,
  defaultWorkspaceCameraModes,
  defaultWorkspaceGridAxes,
} from "./types.js";
export {
  defaultCameraMotion as defaultOnirigiriCameraMotion,
  onirigiriEaseOutQuad,
} from "./presentation/motion-curve.js";

export type { WorkspaceLayoutSnapshot } from "./state/layout-store.js";
export type * from "./types.js";
export type {
  OnirigiriLayout,
  OnirigiriPaneDefinition,
  WorkspaceSceneOptions,
} from "./workspace/workspace-scene.js";
export type {
  OnirigiriShortcutAction,
  OnirigiriShortcutBinding,
  OnirigiriShortcutBindings,
  OnirigiriShortcutDescriptor,
  OnirigiriShortcutFormatOptions,
  OnirigiriShortcutPlatform,
  OnirigiriShortcutScope,
} from "./input/workspace-shortcuts.js";

export { useOnirigiriPaneContentReady } from "./panes/pane-content-readiness.js";
export { useOnirigiriPaneInteractive } from "./panes/pane-interactivity.js";
export type {
  OnirigiriCaptureStatus,
  OnirigiriPaneCaptureReceipt,
  OnirigiriPanePicture,
  OnirigiriPanePictureCaptureListener,
  OnirigiriPanePictureResolver,
} from "./pictures/pane-picture-types.js";

export type {
  PaneLiveRenderer,
  PanePresentation,
  PanePresentationKind,
  PanePresentationPhase,
  PanePresentationContext,
  PanePresentationResolver,
  PanePresentationState,
} from "./presentation/pane-presentation-policy.js";

export { captureOnirigiriPanePicture } from "./pictures/pane-picture-canvas.js";
