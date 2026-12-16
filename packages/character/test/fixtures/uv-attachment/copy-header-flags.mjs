/** Preserve the source binding's flags when refreshing a reduced fixture made by the earlier cutter.
 * Usage: node copy-header-flags.mjs /path/to/original/uvbind.bin.z3
 * Only byte 24's flags word changes; row data and independent expected motion stay intact.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const source = readFileSync(process.argv[2]);
if (!['GUVZ', 'GUV2'].includes(source.toString('ascii', 0, 4)))
  throw new Error('Expected UV binding');
const file = new URL('./clara-smile.json.gz', import.meta.url);
const fixture = JSON.parse(gunzipSync(readFileSync(file)));
const binding = Buffer.from(fixture.uvbind, 'base64');
binding.writeUInt32LE(source.readUInt32LE(24), 24);
fixture.uvbind = binding.toString('base64');
writeFileSync(file, gzipSync(JSON.stringify(fixture), { level: 9 }));
