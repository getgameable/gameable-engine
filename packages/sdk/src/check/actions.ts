import { importAliases } from './calls';
import { tokenize, type Token } from './lexer';
import { end, parts } from './references';
import { location, type GameDiagnostic } from './types';

type Range = [number, number];

/**
 * Inspect literal action declarations and same-file constants without executing code.
 *
 * @param file Source filename.
 * @param source Untrusted source text.
 * @returns Device coverage errors and computed-binding warnings.
 */
export function checkActions(file: string, source: string): GameDiagnostic[] {
  const tokens = tokenize(source);
  const aliases = importAliases(tokens);
  const constants = new Map<string, Range>();
  for (let i = 0; i < tokens.length; i++)
    if (tokens[i].text === 'const' && tokens[i + 2]?.text === '=')
      constants.set(tokens[i + 1].text, [i + 3, end(tokens, i + 3)]);
  const resolve = (range: Range, seen = new Set<string>()): Range => {
    const name = tokens[range[0]]?.text;
    const found = constants.get(name);
    if (found && !seen.has(name)) {
      seen.add(name);
      return resolve(found, seen);
    }
    return range;
  };
  const object = (range: Range): Map<string, Range> | null => {
    const [a] = resolve(range);
    if (tokens[a]?.text !== '{') return null;
    const result = new Map<string, Range>();
    for (const [start, stop] of parts(tokens, a + 1, end(tokens, a) - 1)) {
      const key = tokens[start].value ?? tokens[start].text;
      if (tokens[start + 1]?.text === ':') result.set(key, [start + 2, stop]);
      else if (tokens[start]?.text === '.')
        return null; // spread: cannot prove coverage
      else result.set(key, [start, stop]); // shorthand const
    }
    return result;
  };
  const list = (range: Range | undefined): Token[] | undefined => {
    if (!range) return [];
    const [a] = resolve(range);
    if (tokens[a]?.text !== '[') return undefined;
    const result: Token[] = [];
    for (const [start, stop] of parts(tokens, a + 1, end(tokens, a) - 1)) {
      if (stop !== start + 1) return undefined;
      result.push(tokens[start]);
    }
    return result;
  };
  const diagnostics: GameDiagnostic[] = [];
  const dynamic = (offset: number): void => {
    diagnostics.push({
      file,
      ...location(source, offset),
      severity: 'warning',
      code: 'GAMEABLE_DYNAMIC_ACTION',
      message:
        'Cannot check computed action bindings; use literal declarations or verify device coverage manually',
    });
  };
  for (let i = 0; i < tokens.length; i++) {
    if (
      (aliases.get(tokens[i].text) ?? tokens[i].text) !== 'defineGame' ||
      tokens[i + 1]?.text !== '('
    )
      continue;
    const spec = object([i + 2, end(tokens, i + 2)]);
    if (!spec) {
      dynamic(tokens[i].offset);
      continue;
    }
    const actionsRange = spec.get('actions');
    if (!actionsRange) continue;
    const actions = object(actionsRange);
    if (!actions) {
      dynamic(tokens[actionsRange[0]].offset);
      continue;
    }
    for (const [name, range] of actions) {
      const decl = object(range);
      if (!decl) {
        dynamic(tokens[range[0]].offset);
        continue;
      }
      if (decl.has('axis2')) continue;
      const keys = list(decl.get('keys'));
      const pads = list(decl.get('gamepad'));
      const devices = list(decl.get('devices'));
      const touchRange = decl.get('touch');
      const touch = touchRange ? tokens[resolve(touchRange)[0]] : undefined;
      if (
        !keys ||
        !pads ||
        !devices ||
        (touch && touch.kind !== 'string') ||
        keys.some((k) => k.kind !== 'string') ||
        devices.some((d) => d.kind !== 'string')
      ) {
        dynamic(tokens[range[0]].offset);
        continue;
      }
      const required = decl.has('devices')
        ? devices.map((d) => d.value)
        : ['keyboard', 'gamepad', 'touch'];
      const missing = required.filter((device) =>
        device === 'keyboard'
          ? !keys.some(
              (k) =>
                k.value &&
                !['Tap', 'Hold', 'DoubleTap', 'Drag', 'Pinch', 'StickLeft', 'StickRight'].includes(
                  k.value,
                ) &&
                !k.value.startsWith('TouchButton'),
            )
          : device === 'gamepad'
            ? !pads.some((p) => /^\d+$/.test(p.text) && Number(p.text) <= 31)
            : !touch?.value ||
              !(
                ['tap', 'hold', 'doubleTap'].includes(touch.value) ||
                touch.value.startsWith('button:')
              ),
      );
      if (missing.length)
        diagnostics.push({
          file,
          ...location(source, tokens[range[0]].offset),
          severity: 'error',
          code: 'GAMEABLE_ACTION_NO_DEVICE',
          message: `Action "${name}" has no ${missing.join(', ')} binding; add bindings or restrict devices explicitly`,
        });
    }
  }
  return diagnostics;
}
