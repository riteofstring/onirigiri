import {
  defaultCameraMotion,
  MotionTimeline,
} from "../presentation/motion-curve.js";
import { syncTransformMotionHint } from "../presentation/transform-motion-hint.js";
import type {
  OnirigiriFocusHighlightStyle,
  OnirigiriMotionCurve,
  WorkspaceGridCursorRenderItem,
} from "../types.js";

const cursorFadeMotionCurve: OnirigiriMotionCurve = {
  durationMs: 190,
  easing: (progress) => progress,
};
const cursorFadeOutSplit = 0.35;

interface CursorBox {
  height: number;
  width: number;
  x: number;
  y: number;
}

interface PresentedGridCursorGeometry {
  height: number;
  scale: number;
  width: number;
  x: number;
  y: number;
}

interface CursorBinding {
  host: HTMLElement;
  lastBorderWidth: number;
  lastCellKind: string | null;
  lastHeight: number;
  lastMoving: boolean | null;
  lastOpacity: string;
  lastPresentationMode: string | null;
  lastScale: number;
  lastTransform: string;
  lastVisible: boolean | null;
  lastWidth: number;
  lastX: number;
  lastY: number;
  motion: {
    from: CursorBox;
    fromScale: number;
    style: OnirigiriFocusHighlightStyle;
    to: CursorBox;
  } | null;
  motionHint: Animation | null;
  motionProgress: number;
}

interface WorkspaceGridCursorPresentationWriteCounts {
  attributeWrites: number;
  boxWrites: number;
  transformWrites: number;
}

export class WorkspaceGridCursorPresentation {
  private binding: CursorBinding | null = null;
  private readonly timeline = new MotionTimeline(defaultCameraMotion.overview);

  bindCursorHost(host: HTMLElement | null): () => void {
    if (this.binding?.host === host) {
      return () => undefined;
    }
    this.binding?.motionHint?.cancel();
    this.binding = host ? createCursorBinding(host) : null;
    return () => {
      if (this.binding?.host === host) {
        this.binding.motionHint?.cancel();
        this.binding = null;
      }
    };
  }

  apply(
    item: WorkspaceGridCursorRenderItem,
    moving: boolean,
    worldScale = 1,
  ): WorkspaceGridCursorPresentationWriteCounts {
    const binding = this.binding;
    if (!binding) {
      return emptyWriteCounts();
    }
    const counts = emptyWriteCounts();
    binding.motionHint = syncTransformMotionHint(
      binding.host,
      binding.motionHint,
      moving,
    );
    const geometry = presentedCursorGeometry(binding, item);
    counts.boxWrites += writeBox(binding, geometry);
    counts.attributeWrites += writeStringAttribute(
      binding,
      "data-cell-kind",
      "lastCellKind",
      item.kind,
    );
    counts.attributeWrites += writeStringAttribute(
      binding,
      "data-presentation-mode",
      "lastPresentationMode",
      item.presentationMode,
    );
    counts.attributeWrites += writeBooleanAttribute(
      binding,
      "data-moving",
      "lastMoving",
      moving,
    );
    counts.attributeWrites += writeBooleanAttribute(
      binding,
      "data-visible",
      "lastVisible",
      true,
    );
    counts.transformWrites += writeTransform(binding, geometry, worldScale);
    writeOpacity(binding, cursorOpacity(binding));
    return counts;
  }

  retarget(
    item: WorkspaceGridCursorRenderItem,
    curve: OnirigiriMotionCurve = defaultCameraMotion.overview,
    style: OnirigiriFocusHighlightStyle = "glide",
  ): boolean {
    const binding = this.binding;
    if (!binding) {
      return false;
    }
    const from = displayedCursorBox(binding);
    const to = cursorBoxForItem(item);
    if (!from || sameCursorBox(from, to)) {
      clearCursorMotion(binding);
      return false;
    }
    binding.motion = {
      from,
      fromScale: binding.lastScale,
      style,
      to,
    };
    binding.motionProgress = 0;
    this.timeline.restart(style === "fade" ? cursorFadeMotionCurve : curve);
    return true;
  }

  advanceMotion(deltaMs: number): boolean {
    if (!this.hasActiveMotion()) {
      return false;
    }
    const sample = this.timeline.advance(deltaMs);
    if (this.binding?.motion) {
      this.binding.motionProgress = sample.progress;
    }
    if (sample.done && this.binding) {
      this.binding.motion = null;
      this.binding.motionProgress = 1;
    }
    return this.hasActiveMotion();
  }

  hasActiveMotion(): boolean {
    return this.binding !== null && this.binding.motion !== null;
  }

  compensateForCameraOffset(offset: { x: number; y: number }): void {
    const binding = this.binding;
    if (!binding || !Number.isFinite(binding.lastX) || !Number.isFinite(binding.lastY)) {
      return;
    }
    binding.lastX -= offset.x;
    binding.lastY -= offset.y;
  }

  isMovingTo(item: WorkspaceGridCursorRenderItem): boolean {
    const motion = this.binding?.motion;
    return (
      motion !== undefined &&
      motion !== null &&
      sameCursorBox(motion.to, cursorBoxForItem(item))
    );
  }

  snapMotion(): void {
    this.timeline.finish();
    if (this.binding) {
      this.binding.motion = null;
      this.binding.motionProgress = 1;
      this.binding.motionHint?.cancel();
      this.binding.motionHint = null;
      writeOpacity(this.binding, "");
    }
  }
}

function clearCursorMotion(binding: CursorBinding): void {
  binding.motion = null;
  binding.motionHint?.cancel();
  binding.motionHint = null;
  writeOpacity(binding, "");
}

function createCursorBinding(host: HTMLElement): CursorBinding {
  return {
    host,
    lastBorderWidth: Number.NaN,
    lastCellKind: null,
    lastHeight: Number.NaN,
    lastMoving: null,
    lastOpacity: "",
    lastPresentationMode: null,
    lastScale: Number.NaN,
    lastTransform: "",
    lastVisible: null,
    lastWidth: Number.NaN,
    lastX: Number.NaN,
    lastY: Number.NaN,
    motion: null,
    motionHint: null,
    motionProgress: 1,
  };
}

function presentedCursorGeometry(
  binding: CursorBinding,
  item: WorkspaceGridCursorRenderItem,
): PresentedGridCursorGeometry {
  if (!binding.motion) {
    return cursorGeometryForItem(item);
  }
  const progress = binding.motionProgress;
  if (binding.motion.style === "fade") {
    if (progress < cursorFadeOutSplit) {
      const scale = binding.motion.fromScale;
      return {
        height: binding.motion.from.height / scale,
        scale,
        width: binding.motion.from.width / scale,
        x: binding.motion.from.x,
        y: binding.motion.from.y,
      };
    }
    return cursorGeometryForItem(item);
  }
  const destination = cursorBoxForItem(item);
  const scale = interpolate(
    binding.motion.fromScale,
    normalizedScale(item.scale),
    progress,
  );
  return {
    height:
      interpolate(binding.motion.from.height, destination.height, progress) /
      scale,
    scale,
    width:
      interpolate(binding.motion.from.width, destination.width, progress) /
      scale,
    x: interpolate(binding.motion.from.x, destination.x, progress),
    y: interpolate(binding.motion.from.y, destination.y, progress),
  };
}

function cursorGeometryForItem(
  item: WorkspaceGridCursorRenderItem,
): PresentedGridCursorGeometry {
  return {
    height: item.height,
    scale: normalizedScale(item.scale),
    width: item.width,
    x: item.x,
    y: item.y,
  };
}

function cursorBoxForItem(item: WorkspaceGridCursorRenderItem): CursorBox {
  const scale = normalizedScale(item.scale);
  return {
    height: item.height * scale,
    width: item.width * scale,
    x: item.x,
    y: item.y,
  };
}

function displayedCursorBox(binding: CursorBinding): CursorBox | null {
  if (
    !Number.isFinite(binding.lastHeight) ||
    !Number.isFinite(binding.lastWidth) ||
    !Number.isFinite(binding.lastScale) ||
    !Number.isFinite(binding.lastX) ||
    !Number.isFinite(binding.lastY)
  ) {
    return null;
  }
  return {
    height: binding.lastHeight * binding.lastScale,
    width: binding.lastWidth * binding.lastScale,
    x: binding.lastX,
    y: binding.lastY,
  };
}

function writeBox(
  binding: CursorBinding,
  geometry: PresentedGridCursorGeometry,
): number {
  let writes = 0;
  if (binding.lastWidth !== geometry.width) {
    binding.lastWidth = geometry.width;
    binding.host.style.width = `${geometry.width.toFixed(2)}px`;
    writes += 1;
  }
  if (binding.lastHeight !== geometry.height) {
    binding.lastHeight = geometry.height;
    binding.host.style.height = `${geometry.height.toFixed(2)}px`;
    writes += 1;
  }
  return writes;
}

function writeTransform(
  binding: CursorBinding,
  geometry: PresentedGridCursorGeometry,
  worldScale: number,
): number {
  binding.lastScale = geometry.scale;
  binding.lastX = geometry.x;
  binding.lastY = geometry.y;
  const transform =
    `translate3d(${geometry.x.toFixed(2)}px, ${geometry.y.toFixed(2)}px, 0) ` +
    `scale(${geometry.scale.toFixed(4)})`;
  let writes = 0;
  if (binding.lastTransform !== transform) {
    binding.lastTransform = transform;
    binding.host.style.transform = transform;
    writes += 1;
  }
  const borderWidth = 1 / (geometry.scale * normalizedScale(worldScale));
  if (binding.lastBorderWidth !== borderWidth) {
    binding.lastBorderWidth = borderWidth;
    binding.host.style.borderWidth = `${borderWidth.toFixed(4)}px`;
    writes += 1;
  }
  return writes;
}

function cursorOpacity(binding: CursorBinding): string {
  if (!binding.motion || binding.motion.style !== "fade") {
    return "";
  }
  const progress = Math.min(1, Math.max(0, binding.motionProgress));
  if (progress < cursorFadeOutSplit) {
    const u = progress / cursorFadeOutSplit;
    return Math.max(0, (1 - u) * (1 - u)).toFixed(3);
  }
  const t = (progress - cursorFadeOutSplit) / (1 - cursorFadeOutSplit);
  const inv = 1 - t;
  return Math.min(1, 1 - inv * inv * inv).toFixed(3);
}

function writeOpacity(binding: CursorBinding, opacity: string): void {
  if (binding.lastOpacity === opacity) {
    return;
  }
  binding.lastOpacity = opacity;
  binding.host.style.opacity = opacity;
}

function writeStringAttribute(
  binding: CursorBinding,
  attribute: "data-cell-kind" | "data-presentation-mode",
  cacheKey: "lastCellKind" | "lastPresentationMode",
  value: string,
): number {
  if (binding[cacheKey] === value) {
    return 0;
  }
  binding[cacheKey] = value;
  binding.host.setAttribute(attribute, value);
  return 1;
}

function writeBooleanAttribute(
  binding: CursorBinding,
  attribute: "data-moving" | "data-visible",
  cacheKey: "lastMoving" | "lastVisible",
  value: boolean,
): number {
  if (binding[cacheKey] === value) {
    return 0;
  }
  binding[cacheKey] = value;
  binding.host.setAttribute(attribute, String(value));
  return 1;
}

function sameCursorBox(left: CursorBox, right: CursorBox): boolean {
  return (
    Math.abs(left.height - right.height) <= 0.001 &&
    Math.abs(left.width - right.width) <= 0.001 &&
    Math.abs(left.x - right.x) <= 0.001 &&
    Math.abs(left.y - right.y) <= 0.001
  );
}

function normalizedScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function interpolate(start: number, end: number, progress: number): number {
  return start + (end - start) * progress;
}

function emptyWriteCounts(): WorkspaceGridCursorPresentationWriteCounts {
  return { attributeWrites: 0, boxWrites: 0, transformWrites: 0 };
}
