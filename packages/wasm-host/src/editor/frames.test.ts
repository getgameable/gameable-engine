import { expect, it } from 'vitest';
import { EditorFrames } from './frames';

it('draws canvas-aligned aspect/safe frames, flips aspect, resizes and removes owned DOM', () => {
  const view = new EventTarget();
  interface FakeElement {
    style: Record<string, string>;
    children: unknown[];
    append(...children: unknown[]): void;
    remove(): void;
  }
  const nodes: FakeElement[] = [];
  function element(): FakeElement {
    const node = {
      style: {} as Record<string, string>,
      children: [] as unknown[],
      append(...children: unknown[]) {
        this.children.push(...children);
      },
      remove() {
        const index = nodes.indexOf(this);
        if (index >= 0) nodes.splice(index, 1);
      },
    };
    return node;
  }
  const doc = {
    defaultView: view,
    createElement: element,
    body: {
      append(node: ReturnType<typeof element>) {
        nodes.push(node);
      },
    },
  };
  const rect = { left: 10, top: 20, width: 1000, height: 600 };
  const canvas = {
    ownerDocument: doc,
    getBoundingClientRect: () => rect,
  } as unknown as HTMLCanvasElement;
  const frames = new EditorFrames(canvas);
  frames.configure(2);
  frames.set(true, true);
  expect(nodes).toHaveLength(1);
  expect(nodes[0].style.left).toBe('10px');
  const [aspect, safe] = nodes[0].children as ReturnType<typeof element>[];
  expect(aspect.style.width).toBe('1000px');
  expect(aspect.style.height).toBe('500px');
  expect(safe.style.width).toBe('900px');
  frames.configure(2, true);
  expect(frames.get()).toEqual({ ratio: 2, flipped: true });
  expect(aspect.style.width).toBe('300px');
  rect.height = 400;
  view.dispatchEvent(new Event('resize'));
  expect(aspect.style.width).toBe('200px');
  frames.set(false, true);
  expect(aspect.style.display).toBe('none');
  expect(() => {
    frames.configure(0);
  }).toThrow('aspect');
  frames.dispose();
  expect(nodes).toHaveLength(0);
  view.dispatchEvent(new Event('resize'));
});
