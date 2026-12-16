import ts from 'typescript';
import { spawnCentreY } from '../src/heroDimensions';
import type { StartHerePlacement } from '../src/startHereMessage';

function property(object: ts.ObjectLiteralExpression, key: string) {
  return object.properties.find(
    (member): member is ts.PropertyAssignment =>
      ts.isPropertyAssignment(member) &&
      ts.isStringLiteral(member.name) &&
      member.name.text === key,
  );
}

function record(source: string): ts.ObjectLiteralExpression {
  JSON.parse(source);
  const file = ts.createSourceFile(
    'spawn.json',
    source,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.JSON,
  );
  const statement = file.statements[0];
  if (
    statement &&
    ts.isExpressionStatement(statement) &&
    ts.isObjectLiteralExpression(statement.expression)
  )
    return statement.expression;
  throw new Error('Expected a JSON object.');
}

interface Edit {
  from: number;
  to: number;
  text: string;
}

function replace(node: ts.Node, text: string): Edit {
  return { from: node.getStart(), to: node.end, text };
}

function appendProperties(
  source: string,
  object: ts.ObjectLiteralExpression,
  properties: string[],
): Edit {
  const last = object.properties.at(-1);
  const at = last?.end ?? object.getStart() + 1;
  const prefix = last
    ? /\s*$/.exec(source.slice(object.getStart(), last.getStart()))?.[0] || ''
    : /\s*/.exec(source.slice(at, object.end - 1))?.[0] || '';
  return { from: at, to: at, text: (last ? ',' : '') + prefix + properties.join(',' + prefix) };
}

function editField(
  object: ts.ObjectLiteralExpression,
  key: string,
  value: number | readonly number[],
  edits: Edit[],
  added: string[],
): void {
  const node = property(object, key)?.initializer;
  const text = typeof value === 'number' ? String(value) : `[${value.join(', ')}]`;
  if (
    typeof value !== 'number' &&
    node &&
    ts.isArrayLiteralExpression(node) &&
    node.elements.length === value.length
  ) {
    node.elements.forEach((element, i) => edits.push(replace(element, String(value[i]))));
  } else if (node) {
    edits.push(replace(node, text));
  } else {
    added.push(`"${key}": ${text}`);
  }
}

function update(
  source: string,
  object: ts.ObjectLiteralExpression,
  position: StartHerePlacement['position'],
  angleKey: 'yaw' | 'facing',
  facing: number,
): string {
  const edits: Edit[] = [];
  const added: string[] = [];
  editField(object, 'position', position, edits, added);
  // A level's quaternion, when present, takes precedence over its yaw.
  const quaternion = angleKey === 'yaw' && property(object, 'rotation');
  if (quaternion) {
    const half = (facing * Math.PI) / 360;
    editField(object, 'rotation', [0, Math.sin(half), 0, Math.cos(half)], edits, added);
  }
  if (!quaternion || property(object, angleKey)) {
    editField(object, angleKey, facing, edits, added);
  }

  if (added.length) edits.push(appendProperties(source, object, added));
  for (const edit of edits.sort((a, b) => b.from - a.from || b.to - a.to)) {
    source = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
  }
  return source;
}

export function rewriteLevelSpawn(source: string, placement: StartHerePlacement): string {
  const actors = property(record(source), 'actors')?.initializer;
  if (actors && ts.isArrayLiteralExpression(actors)) {
    for (const actor of actors.elements) {
      if (!ts.isObjectLiteralExpression(actor)) continue;
      const kind = property(actor, 'class')?.initializer;
      const name = property(actor, 'name')?.initializer;
      if (
        kind &&
        ts.isStringLiteral(kind) &&
        kind.text === 'PlayerStart' &&
        name &&
        ts.isStringLiteral(name) &&
        name.text === 'playerStart'
      ) {
        const [x, y, z] = placement.position;
        return update(source, actor, [x, spawnCentreY(y), z], 'yaw', placement.facing);
      }
    }
  }
  throw new Error('The level has no PlayerStart named playerStart.');
}

export function rewriteWorldSpawn(source: string, placement: StartHerePlacement): string {
  const root = record(source);
  const place = property(root, 'place')?.initializer;
  if (!place || !ts.isObjectLiteralExpression(place)) throw new Error('The world has no place.');
  const spawn = property(place, 'spawn')?.initializer;
  if (spawn && ts.isObjectLiteralExpression(spawn))
    return update(source, spawn, placement.position, 'facing', placement.facing);
  const value = `{ "position": [${placement.position.join(', ')}], "facing": ${String(placement.facing)} }`;
  const edit = spawn
    ? replace(spawn, value)
    : appendProperties(source, place, [`"spawn": ${value}`]);
  return source.slice(0, edit.from) + edit.text + source.slice(edit.to);
}
