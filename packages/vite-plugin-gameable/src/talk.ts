/**
 * `gameable({ talk })`: the conversation relay inside the game's own dev (and preview) server, so a talking character
 * needs no second process. The relay holds the Gameable API key server-side (`GAMEABLE_API_KEY`, from `.env.local` or
 * the environment), uploads each character's story file to the conversation service when the server starts and again
 * when the file changes, and serves `<base>talk/conversation` (websocket) and `<base>talk/transcribe` to the page,
 * which `talkingCharacters()` from `gameable/conversation` connects to by default.
 *
 * A static build has no server: a published game needs a relay of its own (`createConversationRelay`).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { basename, dirname, join, resolve as resolvePath } from 'node:path';

/** One talking character: its story file, and optionally the lip-sync model the service animates its face with. */
export interface TalkCharacter {
  /** The story file (Convorcher story YAML), relative to the Vite root, e.g. `stories/elora.yaml`. */
  story: string;
  /** The lip-sync model (`isaac-gnm` for a studio head's native frames); ARKit-52 weights without it. */
  a2f?: string;
}

/** The `talk` option of the Vite plugin. */
export interface GameableTalkOptions {
  /**
   * Characters named here, by the id the game uses: `{ elora: 'src/elora.story.yaml' }`. Besides these, every
   * `src/<id>.story.yaml` is found by itself, as it is added and saved: its id is the file's name.
   */
  characters?: Readonly<Record<string, string | TalkCharacter>>;
  /** Where the relay is, under the app's base. Default `talk`. */
  path?: string;
  /** Page origins allowed besides loopback ones (`http://localhost:*`, `http://127.0.0.1:*`). */
  origins?: readonly string[];
  /**
   * The lip-sync models for characters without one of their own (no `a2f`), by the story's
   * `story.character.gender`. Default: `myra` for women, `isaac` for men.
   */
  faces?: { female?: string; male?: string };
}

/** The slice of a Vite server (dev or preview) the relay mounts on. */
export interface TalkServer {
  config: {
    base: string;
    root: string;
    mode: string;
    envDir?: string | false;
    logger: { info(msg: string): void; warn(msg: string): void; error(msg: string): void };
  };
  middlewares: {
    use(fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void): void;
  };
  httpServer: Server | null;
  watcher?: {
    add(paths: string | readonly string[]): void;
    on(event: 'add' | 'change', fn: (file: string) => void): void;
  };
}

/** A story file the relay finds by itself: `src/<id>.story.yaml`. */
const STORY_FILE = /^([a-z0-9][a-z0-9-]{0,63})\.story\.ya?ml$/;

/** Loopback pages, whatever the port: a dev server is reached directly and through proxies in front of it. */
const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Mount the relay on a Vite server.
 *
 * @param server The dev or preview server.
 * @param talk The plugin's `talk` option.
 * @param env The environment the key is read from (`loadEnv(mode, envDir, '')` merged under `process.env`).
 * @returns When the stories have been uploaded (or failed, which is logged).
 */
export function mountTalk(
  server: TalkServer,
  talk: GameableTalkOptions,
  env: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  const log = server.config.logger;
  const prefix = `${server.config.base.replace(/\/+$/, '')}/${(talk.path ?? 'talk').replace(/^\/+|\/+$/g, '')}`;
  type Relay = {
    request(req: IncomingMessage, res: ServerResponse): boolean;
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
    close(): void;
  };
  let relay: Relay | null = null;
  let off = '';
  // The routes are registered now, before Vite's own (its page fallback would answer them otherwise); the relay
  // behind them is loaded next.
  server.middlewares.use((req, res, next) => {
    if (relay?.request(req, res)) return;
    if (relay === null && (req.url ?? '').startsWith(`${prefix}/`)) {
      res.statusCode = 503;
      res.end(JSON.stringify({ error: off || 'the talk relay is starting' }));
      return;
    }
    next();
  });
  server.httpServer?.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    // a socket that is not the relay's (Vite's own HMR) is left for its handler
    if (relay !== null) relay.upgrade(req, socket, head);
    else if ((req.url ?? '').startsWith(`${prefix}/`)) socket.destroy();
  });
  server.httpServer?.on('close', () => {
    relay?.close();
  });
  return start();

  /**
   * Load the relay, then upload every story and watch the files.
   *
   * @returns When every story has been tried.
   */
  async function start(): Promise<void> {
    const relayModule = await import('@gameable/conversation/relay');
    const services = relayModule.servicesFromEnv(env);
    if (services === undefined) {
      off = 'Talking needs GAMEABLE_API_KEY on the dev server';
      log.warn(
        'gameable: talk needs GAMEABLE_API_KEY (the API key from your Gameable account) in .env.local or the ' +
          'environment; talking characters are off.',
      );
      return;
    }
    const allowed = new Set(talk.origins ?? []);
    // filled in as each story is uploaded: a character whose story failed has no entry, and the page hears "closed"
    const characters: Record<string, { character: string; story: string; a2f?: string }> = {};
    relay = relayModule.createRelayHandlers(
      { ...services, origins: [...allowed], characters },
      { prefix, allowOrigin: (origin) => LOOPBACK.test(origin) || allowed.has(origin) },
    );
    const entries: { id: string; file: string; a2f?: string }[] = Object.entries(
      talk.characters ?? {},
    ).map(([id, spec]) => {
      const config = typeof spec === 'string' ? { story: spec } : spec;
      return { id, file: resolvePath(server.config.root, config.story), a2f: config.a2f };
    });
    // every src/<id>.story.yaml besides: a game adds a character by adding its story file
    const src = resolvePath(server.config.root, 'src');
    const found = (file: string): { id: string; file: string } | null => {
      const m = STORY_FILE.exec(basename(file));
      return m && resolvePath(dirname(file)) === src ? { id: m[1], file: resolvePath(file) } : null;
    };
    for (const name of existsSync(src) ? readdirSync(src) : []) {
      const entry = found(join(src, name));
      if (entry && !entries.some((e) => e.id === entry.id)) entries.push(entry);
    }
    const upload = async (entry: (typeof entries)[number]): Promise<void> => {
      try {
        const yaml = readFileSync(entry.file, 'utf8');
        const got = await relayModule.provisionStory(services, yaml);
        // a face: the character's own model, else the default for its gender, else none (audio only)
        const a2f = entry.a2f ?? relayModule.faceFor(got.gender, talk.faces);
        characters[entry.id] = {
          character: got.character,
          story: got.story,
          ...(a2f !== undefined ? { a2f } : {}),
        };
        log.info(
          `gameable: talk: ${entry.id} is ready (story ${got.story}, character ${got.character}, ` +
            (a2f !== undefined
              ? `face ${a2f})`
              : 'no face: add story.character.gender (female or male) to its story file for lip sync)'),
        );
      } catch (error) {
        log.error(
          `gameable: talk: ${entry.id}'s story (${entry.file}) was not taken: ${(error as Error).message}`,
        );
      }
    };
    server.watcher?.add(entries.map((entry) => entry.file));
    const saved = (file: string): void => {
      let entry = entries.find((e) => resolvePath(e.file) === resolvePath(file));
      if (!entry) {
        const fresh = found(file);
        if (!fresh || entries.some((e) => e.id === fresh.id)) return;
        entries.push(fresh);
        entry = fresh;
      }
      void upload(entry);
    };
    server.watcher?.on('change', saved);
    server.watcher?.on('add', saved);
    await Promise.all(entries.map(upload));
    log.info(
      `gameable: talk: the relay is at ${prefix}/ for ${entries.length ? entries.map((e) => e.id).join(', ') : 'no characters yet (add src/<id>.story.yaml)'}`,
    );
  }
}
