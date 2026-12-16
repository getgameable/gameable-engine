import { vi, type Mock } from 'vitest';

/** Minimal DOM for diagnostics tests, with real EventTarget delivery. */
export class TestElement {
  readonly children: TestElement[] = [];
  readonly style = { cssText: '', fontWeight: '' };
  readonly attributes = new Map<string, string>();
  className = '';
  hidden = false;
  value = '';
  type = '';
  onclick: (() => void) | null = null;
  private text = '';
  parent: TestElement | null = null;
  constructor(readonly tagName: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(value: string) {
    this.text = value;
    this.children.length = 0;
  }
  setAttribute(key: string, value: string): void {
    this.attributes.set(key, value);
  }
  append(...children: TestElement[]): void {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children: TestElement[]): void {
    this.children.length = 0;
    this.text = '';
    this.append(...children);
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
  }
  select(): void {
    /* Stub for clipboard fallback. */
  }
}

/** The DOM and browser controls exposed to diagnostics tests. */
interface TestDom {
  body: TestElement;
  doc: {
    body: TestElement;
    createElement(tag: string): TestElement;
    querySelector(): TestElement | null;
    execCommand: Mock<(command: string) => boolean>;
  };
  location: { href: string; reload: Mock<() => void> };
  clipboard: { writeText: Mock<(text: string) => Promise<void>> };
}

/**
 * Build browser facilities for card and clipboard tests.
 *
 * @returns The fake document, location and clipboard.
 */
export function testDom(): TestDom {
  const body = new TestElement('body');
  const doc = {
    body,
    createElement: (tag: string) => new TestElement(tag),
    querySelector: () => body.children.find((c) => c.attributes.has('data-aos-error')) ?? null,
    execCommand: vi.fn<(command: string) => boolean>(() => true),
  };
  const location = { href: 'https://example.test/game', reload: vi.fn() };
  const clipboard = {
    writeText: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined),
  };
  return { doc, body, location, clipboard };
}
