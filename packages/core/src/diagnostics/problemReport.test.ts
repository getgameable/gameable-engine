import { describe, expect, it, vi } from 'vitest';
import { reportProblem } from './problemReport.js';
import { installDiagnostics, type DiagnosticsTarget } from './store.js';
import { testDom } from './testDom.js';

function browser(storage = new Map<string, string>()) {
  const dom = testDom();
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue({ ok: true } as Response);
  const target: DiagnosticsTarget = {
    document: dom.doc as unknown as Document,
    location: {
      ...dom.location,
      href: 'https://user:password@example.test/game?token=secret#private',
    },
    console: { warn: vi.fn(), error: vi.fn() },
    navigator: { clipboard: dom.clipboard as unknown as Clipboard, userAgent: 'test browser' },
    fetch,
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
      removeItem: (key) => {
        storage.delete(key);
      },
    },
    __gameableReportUrl: 'https://reports.test/problem',
    __gameableReportBuild: {
      gameId: 'tiny',
      version: '1.2.3',
      engineVersion: '0.1.0',
      composition: 'abc',
    },
  };
  return { target, fetch, storage, ...dom };
}

const fatal = {
  assetId: 'world',
  entity: 7,
  status: 500,
  code: 'GAMEABLE_GUEST_FAILED',
  phase: 'guest' as const,
  severity: 'fatal' as const,
  message: 'Guest failed at https://example.test/game?token=secret#private',
  source: '@gameable/host',
  stack: Array.from({ length: 12 }, (_, i) => `at game.ts:${String(i)}:1`).join('\n'),
};

async function report(page: ReturnType<typeof browser>) {
  const store = installDiagnostics(page.target);
  for (let i = 0; i < 60; i++)
    store.report({ ...fatal, severity: 'info', message: `event ${String(i)}` });
  store.report(fatal);
  const controls = page.body.children[0].children;
  controls.find((element) => element.tagName === 'input')!.value = 'jumping\nthen stopped';
  controls.find((element) => element.textContent === 'Report problem')!.onclick!();
  await vi.waitFor(() => {
    expect(page.fetch).toHaveBeenCalledTimes(1);
  });
}

describe('Report problem', () => {
  it('posts the documented JSON without query strings, fragments or credentials', async () => {
    const page = browser();
    await report(page);
    const [url, options] = page.fetch.mock.calls[0];
    expect(url).toBe(page.target.__gameableReportUrl);
    expect(options).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    const body = JSON.parse(options!.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      build: page.target.__gameableReportBuild,
      phase: 'guest',
      code: fatal.code,
      message: 'Guest failed at https://example.test/game',
      userAgent: 'test browser',
      url: 'https://example.test/game',
      description: 'jumping then stopped',
    });
    expect(body.stack).toBe(fatal.stack.split('\n').slice(0, 8).join('\n'));
    expect(body.recent).toHaveLength(50);
    expect((body.recent as Record<string, unknown>[]).at(-1)).toMatchObject({
      assetId: 'world',
      entity: 7,
      status: 500,
    });
    expect(options!.body).not.toMatch(/secret|private|password|token=/);
  });

  it.each([true, false])(
    'keeps a failed POST and retries once on next load (retry succeeds=%s)',
    async (ok) => {
      const page = browser();
      page.fetch.mockRejectedValue(new Error('offline'));
      await report(page);
      await vi.waitFor(() => {
        expect(page.storage.size).toBe(1);
      });
      const next = browser(page.storage);
      next.fetch.mockResolvedValue({ ok } as Response);
      installDiagnostics(next.target);
      await vi.waitFor(() => {
        expect(next.fetch).toHaveBeenCalledTimes(1);
      });
      expect(next.fetch.mock.calls[0][1]?.body).toBe(page.fetch.mock.calls[0][1]?.body);
      expect(page.storage.size).toBe(0);
      const third = browser(page.storage);
      installDiagnostics(third.target);
      expect(third.fetch).not.toHaveBeenCalled();
    },
  );

  it('has no report button or field without an endpoint', () => {
    const page = browser();
    delete page.target.__gameableReportUrl;
    installDiagnostics(page.target).report(fatal);
    expect(page.body.children[0].children.map((element) => element.textContent)).toContain(
      'Copy details',
    );
    expect(
      page.body.children[0].children.some(
        (element) => element.textContent === 'Report problem' || element.tagName === 'input',
      ),
    ).toBe(false);
    expect(page.fetch).not.toHaveBeenCalled();
  });

  it('survives blocked storage and an HTTP error', async () => {
    const page = browser();
    page.target.sessionStorage!.getItem = () => {
      throw new Error('blocked');
    };
    page.target.sessionStorage!.setItem = () => {
      throw new Error('blocked');
    };
    page.fetch.mockResolvedValue({ ok: false } as Response);
    await report(page);
    await vi.waitFor(() => {
      expect(page.body.textContent).toContain('Report failed');
    });
  });
});

it('uses the latest sandbox stack log when the fatal card has only a message', async () => {
  const page = browser();
  const store = installDiagnostics(page.target);
  store.report({
    ...fatal,
    severity: 'error',
    stack: undefined,
    message: 'wasm sandbox is dead: Error: probe\n    at update (src/game.ts:7:5)',
  });
  store.report({ ...fatal, stack: undefined });
  await reportProblem(page.target, store.list().at(-1)!, '');
  const body = JSON.parse(page.fetch.mock.calls[0][1]!.body as string) as { stack: string };
  expect(body.stack).toContain('src/game.ts:7:5');
});
