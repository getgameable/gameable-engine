import { expect, it } from 'vitest';
import { rewriteLevelSpawn, rewriteWorldSpawn } from '../scripts/rewriteSpawn';
import type { StartHerePlacement } from '../src/startHereMessage';

const placement: StartHerePlacement = { position: [2, 0, -4.25], facing: 123.5 };

it('changes the named PlayerStart while preserving its position formatting and the rest of the level', () => {
  const marker = '{ "class": "PlayerStart", "name": "playerStart", "position": [0,  0,0] }';
  const source = `{
  "actors": [
    { "class": "PlayerStart", "name": "other", "position": [0,  0,0], "yaw": 90 },
    ${marker},
    {"class":"TargetPoint","name":"example with } and \\"yaw\\": 3", "position":[0, 0, 0]}
  ],
  "format": 1,
  "place": null
}
`;
  const rewritten = rewriteLevelSpawn(source, placement);
  expect(rewritten).toBe(
    source.replace(marker, marker.replace('[0,  0,0] }', '[2,  1.2,-4.25], "yaw": 123.5 }')),
  );
  expect(rewriteLevelSpawn(rewritten, placement)).toBe(rewritten);
});

it('rewrites world spawn coordinates and facing while preserving other fields', () => {
  const source = `{
  "version": 1,
  "spawn": "unrelated root field",
  "place": {
    "use": "splat",
    "spawn": {
      "extra": {"position": [0, 0, 0]},
      "position": [
        0,  0,
        0
      ],
      "facing": 180
    }
  }
}
`;
  expect(rewriteWorldSpawn(source, placement)).toBe(
    source
      .replace('        0,  0,\n        0', '        2,  0,\n        -4.25')
      .replace('180', '123.5'),
  );
});

it('adds a spawn to a world that used the default', () => {
  expect(rewriteWorldSpawn('{\n  "version": 1,\n  "place": { "use": null }\n}\n', placement)).toBe(
    '{\n  "version": 1,\n  "place": { "use": null, "spawn": { "position": [2, 0, -4.25], "facing": 123.5 } }\n}\n',
  );
});

it('updates the authoritative quaternion when a PlayerStart has one', () => {
  const source =
    '{"actors":[{"class":"PlayerStart","name":"playerStart","position":[0,0,0],"rotation":[0, 1, 0, 0]}]}';
  expect(rewriteLevelSpawn(source, { position: [2, 0, -4.25], facing: 0 })).toBe(
    source.replace('[0,0,0]', '[2,1.2,-4.25]').replace('[0, 1, 0, 0]', '[0, 0, 0, 1]'),
  );
});
