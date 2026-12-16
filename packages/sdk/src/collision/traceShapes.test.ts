import { expect, it } from 'vitest';
import { shapeForQuery, shapeForSimulation, type CollisionTraceFlag } from './bodySetup';

it.each([
  ['simpleAndComplex', 'box', 'mesh', 'box'],
  ['simpleAsComplex', 'box', 'box', 'box'],
  ['complexAsSimple', 'mesh', 'mesh', 'mesh'],
] as const)(
  'routes %s simple query, complex query and simulation',
  (flag, simple, complex, simulation) => {
    const setup = {
      simple: 'box',
      complex: 'mesh',
      collisionTraceFlag: flag as CollisionTraceFlag,
    };
    expect(shapeForQuery(setup)).toBe(simple);
    expect(shapeForQuery({ ...setup, traceComplex: true })).toBe(complex);
    expect(shapeForSimulation(setup)).toBe(simulation);
  },
);
it('requires project default resolution and honors it', () => {
  const setup = { simple: 'box', complex: 'mesh', collisionTraceFlag: 'useDefault' as const };
  expect(() => shapeForQuery(setup)).toThrow('defaultFlag');
  expect(() => shapeForSimulation(setup)).toThrow('defaultFlag');
  expect(shapeForQuery({ ...setup, defaultFlag: 'complexAsSimple' })).toBe('mesh');
  expect(shapeForSimulation({ ...setup, defaultFlag: 'simpleAsComplex' })).toBe('box');
});
