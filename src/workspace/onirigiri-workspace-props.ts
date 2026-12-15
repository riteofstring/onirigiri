import type { OnirigiriWorkspaceProps } from "./onirigiri-workspace-types.js";
import {
  defaultWorkspaceCameraModes,
  defaultWorkspaceGridAxes,
} from "../types.js";

const defaults = {
  allowResizedPanesToOverflowViewport: false,
  keepHeightWhenSplitting: false,
  ariaLabel: "Onirigiri workspace",
  cameraModes: defaultWorkspaceCameraModes,
  compactBreakpoint: 640,
  compactPanePeek: 0,
  directionControlMode: "focus",
  focusAnchor: "center",
  focusCamera: "always",
  focusPlacement: "anchor",
  focusPaneOnPointer: true,
  gridAxes: defaultWorkspaceGridAxes,
  initialLayout: null,
  initialPanes: [],
  minimapAdjustable: true,
  panePictures: false,
  pictureBudgetBytes: 256 * 1024 * 1024,
  pictureRasterBudgetBytes: 256 * 1024 * 1024,
  pictureMinLongEdgePx: 128,
  captureMissingOverviewPictures: false,
  retainedAreaBudgetViewports: 8,
  preloadMarginPanes: 1,
  shortcutScope: "workspace",
  showControls: true,
  showMinimap: false,
  showOverviewControl: true,
  workspaceId: "onirigiri-workspace",
} satisfies Partial<OnirigiriWorkspaceProps>;

type DefaultedKey = keyof typeof defaults;

export type ResolvedOnirigiriWorkspaceProps = Omit<
  OnirigiriWorkspaceProps,
  DefaultedKey
> &
  Required<Pick<OnirigiriWorkspaceProps, DefaultedKey>>;

export function resolveOnirigiriWorkspaceProps(
  props: OnirigiriWorkspaceProps,
): ResolvedOnirigiriWorkspaceProps {
  return {
    ...props,
    ...withDefinedOverrides(
      defaults as Required<Pick<OnirigiriWorkspaceProps, DefaultedKey>>,
      props,
    ),
  };
}

function withDefinedOverrides<T extends object>(
  defaultValues: T,
  overrides: { [K in keyof T]?: T[K] | undefined },
): T {
  const resolved = { ...defaultValues };
  for (const key in defaultValues) {
    const value = overrides[key];
    if (value !== undefined) {
      resolved[key] = value;
    }
  }
  return resolved;
}
