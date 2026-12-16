import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecalLayer } from './effects';

/** A 2D context that only counts what reaches the pixels. */
function recordingCanvas(): { fills: () => number; clears: () => number } {
  let fills = 0;
  let clears = 0;
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'fill' || key === 'fillRect') return () => fills++;
        if (key === 'clearRect') return () => clears++;
        if (key === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
        return () => undefined;
      },
      set: () => true,
    },
  );
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
  return { fills: () => fills, clears: () => clears };
}

const VIEW = { x: 0, y: 0, w: 800, h: 600 };
const screen = new Proxy({}, { get: () => () => undefined }) as CanvasRenderingContext2D;

describe('DecalLayer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('paints a new mark without repainting the ones already on the ground', () => {
    const canvas = recordingCanvas();
    const layer = new DecalLayer();
    layer.resize(1000, 1000, 0, 0);
    for (let i = 0; i < 300; i++) layer.add(i, i, 8, '#5c1015', 0);
    layer.draw(screen, VIEW);
    const afterFirst = canvas.fills();
    expect(afterFirst).toBe(300);

    layer.add(10, 10, 8, '#5c1015', 0);
    layer.draw(screen, VIEW);
    expect(canvas.fills() - afterFirst).toBe(1);
    expect(canvas.clears()).toBe(1);
  });

  it('paints nothing on a frame where nothing landed', () => {
    const canvas = recordingCanvas();
    const layer = new DecalLayer();
    layer.resize(1000, 1000, 0, 0);
    layer.splatter(50, 50, 40);
    layer.draw(screen, VIEW);
    const before = canvas.fills();
    for (let i = 0; i < 10; i++) layer.draw(screen, VIEW);
    expect(canvas.fills()).toBe(before);
  });

  it('keeps painting one mark at a time once the record is full', () => {
    const canvas = recordingCanvas();
    const layer = new DecalLayer();
    layer.resize(1000, 1000, 0, 0);
    for (let i = 0; i < 2000; i++) {
      layer.add(i % 1000, i % 700, 6, '#5c1015', 0);
      layer.draw(screen, VIEW);
    }
    expect(canvas.fills()).toBe(2000);
    expect(layer.paintedTotal).toBe(2000);
  });

  it('starts clean in a new arena', () => {
    const canvas = recordingCanvas();
    const layer = new DecalLayer();
    layer.resize(1000, 1000, 0, 0);
    layer.splatter(50, 50, 40);
    layer.draw(screen, VIEW);
    layer.clear();
    layer.resize(1200, 800, 0, 0);
    layer.scorch(100, 100, 30);
    layer.draw(screen, VIEW);
    expect(canvas.clears()).toBe(2);
    expect(layer.paintedTotal).toBeGreaterThan(1);
  });
});
