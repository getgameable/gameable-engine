/** Game-file address checks shared by docs:lint and its tests. */
import { SITE_ROOTS } from '../../packages/assets/src/manifest.ts';

const ALLOW_ROOT_PATH = '<!-- docs-lint: allow-root-path -->';
const GAME_FOLDERS =
  'worlds|assets|characters|levels|sets|generated|models|sounds|things|pictures|videos|images|fonts|data|music|sfx';

/**
 * Find quoted game-file addresses in Markdown code, preserving source line numbers.
 *
 * @param {string} file Repo-relative filename for diagnostics.
 * @param {string} text Markdown or a generated llms bundle.
 * @returns {string[]} Diagnostics ready to print.
 */
export function rootPathProblems(file, text) {
  const problems = [];
  const lines = text.split('\n');
  const address = new RegExp(
    '([\'"`])(\\/(?:' + GAME_FOLDERS + ')(?:[/?#][^\'"`\\r\\n]*)?)\\1',
    'g',
  );
  let fence = null;
  for (const [index, line] of lines.entries()) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line.trimStart());
    if (marker) {
      if (fence === null) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (lines[index - 1]?.includes(ALLOW_ROOT_PATH)) continue;
    const snippets = fence === null ? [...line.matchAll(/(`+)(.*?)\1/g)].map((m) => m[2]) : [line];
    for (const snippet of snippets) {
      for (const match of snippet.matchAll(address)) {
        const value = match[2];
        if (SITE_ROOTS.includes(value.slice(1).split(/[/?#]/, 1)[0])) continue;
        problems.push(
          `${file}:${String(index + 1)}: a game file address starting with '/' (${value}): write it relative (${value.slice(1)})`,
        );
      }
    }
  }
  return problems;
}
