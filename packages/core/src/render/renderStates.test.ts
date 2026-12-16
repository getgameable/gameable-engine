import { expect, it } from 'vitest';
import { RenderStates } from './renderStates';

it('restores complete-view transactions in reverse order on draw and begin failures', () => {
  const states = new RenderStates();
  const calls: string[] = [];
  const detach = states.add({
    begin() {
      calls.push('begin A');
    },
    end() {
      calls.push('end A');
    },
  });
  states.add({
    begin() {
      calls.push('begin B');
    },
    end() {
      calls.push('end B');
    },
  });
  expect(() => {
    states.run(() => {
      throw new Error('draw');
    });
  }).toThrow('draw');
  expect(calls).toEqual(['begin A', 'begin B', 'end B', 'end A']);
  detach();
  detach();
  calls.length = 0;
  states.add({
    begin() {
      throw new Error('begin');
    },
    end() {
      calls.push('partial end');
    },
  });
  expect(() => {
    states.run(() => {});
  }).toThrow('begin');
  expect(calls).toEqual(['begin B', 'partial end', 'end B']);
});
