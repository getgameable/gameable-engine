/**
 * The registry the smoke test installs from: it serves what was published to it and
 * refuses every other engine name, so a missing package fails the install.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { startRegistry } from './registry-smoke.mjs';

test('the registry serves a published package and refuses engine names it does not hold', async () => {
  const registry = await startRegistry();
  try {
    const tarball = Buffer.from('not really a tarball');
    const put = await fetch(`${registry.url}@gameable%2fcore`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: '@gameable/core',
        'dist-tags': { latest: '0.2.0' },
        versions: {
          '0.2.0': {
            name: '@gameable/core',
            version: '0.2.0',
            dist: { tarball: 'http://elsewhere/@gameable/core/-/@gameable/core-0.2.0.tgz' },
          },
        },
        _attachments: { '@gameable/core-0.2.0.tgz': { data: tarball.toString('base64') } },
      }),
    });
    assert.equal(put.status, 201);

    const packument = await (await fetch(`${registry.url}@gameable%2fcore`)).json();
    const url = packument.versions['0.2.0'].dist.tarball;
    assert.equal(url, `${registry.url}@gameable/core/-/core-0.2.0.tgz`);
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), tarball);

    // Never sent on to npmjs, published there or not.
    for (const name of ['@gameable%2fsdk', 'gameable', 'create-gameable'])
      assert.equal((await fetch(`${registry.url}${name}`)).status, 404, name);
  } finally {
    await registry.close();
  }
});
