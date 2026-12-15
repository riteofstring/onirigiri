declare const GPUTextureUsage: {
  readonly COPY_SRC: number;
  readonly COPY_DST: number;
  readonly TEXTURE_BINDING: number;
  readonly RENDER_ATTACHMENT: number;
};

export function configurePaneWebGPUContext(
  context: GPUCanvasContext,
  device: GPUDevice,
): void {
  context.configure({
    device,
    format: "rgba8unorm",
    alphaMode: "premultiplied",
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
}

export function createPaneCaptureTexture(
  device: GPUDevice,
  width: number,
  height: number,
): GPUTexture {
  return device.createTexture({
    size: [width, height],
    format: "rgba8unorm",
    usage:
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING,
  });
}

export interface ElementImage {
  readonly width?: number;
  close(): void;
}

export interface ElementCanvas extends HTMLCanvasElement {
  requestPaint(): void;
  captureElementImage(element: Element): ElementImage;
  getElementImageDefaultSize?(image: ElementImage): {
    width: number;
    height: number;
  };
  updateElementGeometry?(element: Element): void;
  clearElementGeometry?(element: Element): void;
}

export interface ElementPaintEvent extends Event {
  readonly changedElements: readonly Element[];
}

interface ElementQueue extends GPUQueue {
  copyElementImageToTexture?(
    source: { source: ElementImage },
    destination: {
      destination: { texture: GPUTexture; premultipliedAlpha: boolean };
      width: number;
      height: number;
    },
  ): void;
  drawElementImageToTexture?(
    source: { source: ElementImage },
    destination: { texture: GPUTexture; premultipliedAlpha: boolean },
  ): void;
}

export const ELEMENT_CANVAS_ATTRIBUTES = {
  layoutsubtree: "",
  content: "drawable",
} as const;

export function markElementCanvas(canvas: Element): void {
  for (const [name, value] of Object.entries(ELEMENT_CANVAS_ATTRIBUTES))
    canvas.setAttribute(name, value);
}

export function elementImageWidth(
  canvas: ElementCanvas,
  image: ElementImage,
): number {
  return image.width ?? canvas.getElementImageDefaultSize!(image).width;
}

export function canDrawElementImages(queue: GPUQueue): boolean {
  const { copyElementImageToTexture, drawElementImageToTexture } =
    queue as ElementQueue;
  return (
    typeof copyElementImageToTexture === "function" ||
    typeof drawElementImageToTexture === "function"
  );
}

export function drawElementImage(
  queue: GPUQueue,
  image: ElementImage,
  texture: GPUTexture,
  premultipliedAlpha: boolean,
): void {
  const elementQueue = queue as ElementQueue;
  if (elementQueue.copyElementImageToTexture)
    elementQueue.copyElementImageToTexture(
      { source: image },
      {
        destination: { texture, premultipliedAlpha },
        width: texture.width,
        height: texture.height,
      },
    );
  else
    elementQueue.drawElementImageToTexture!(
      { source: image },
      { texture, premultipliedAlpha },
    );
}
