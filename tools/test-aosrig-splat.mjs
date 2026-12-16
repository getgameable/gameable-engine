/* global GPUBufferUsage, GPUMapMode */
/**
 * Real WebGPU numerical acceptance of the WGSL deformation (`bound_splat.wgsl`, the `deform: 'wgsl'`
 * path of createAosrigSplat), using the renderer's device. The TSL passes, the default, are checked
 * against this path in the character package's own tests.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
// The same folder as Vite's /@fs/ path wants it: forward slashes, one leading slash (Windows too).
const fsRoot = `/${root.replaceAll('\\', '/').replace(/^\//, '')}`;
const server = await createServer({
  root: root + 'examples/character-showcase',
  configFile: root + 'examples/character-showcase/vite.config.ts',
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
// GAMEABLE_BROWSER_PATH: a browser on the machine (Edge, Chrome) on its real graphics card, for a
// machine without Playwright's own; otherwise Playwright's Chromium on software WebGPU.
const browser = await chromium.launch(
  process.env.GAMEABLE_BROWSER_PATH
    ? {
        executablePath: process.env.GAMEABLE_BROWSER_PATH,
        headless: true,
        args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-gpu'],
      }
    : {
        channel: 'chromium',
        headless: true,
        args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
      },
);
try {
  const page = await browser.newPage();
  await page.route('**/gpu-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<html><body>Deformation test</body></html>' }),
  );
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/gpu-test`);
  const result = await page.evaluate(
    async ({ root, code }) => {
      const { WebGPURenderer } = await import(
        `/@fs${root}node_modules/three/build/three.webgpu.js`
      );
      const { getGPUDevice } = await import(`/@fs${root}packages/splat/src/backendBuffers.ts`);
      const renderer = new WebGPURenderer();
      await renderer.init();
      const device = getGPUDevice(renderer);
      const errors = [];
      device.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
      const owned = [];
      const make = (data, usage) => {
        const b = device.createBuffer({
          size: data.byteLength,
          usage: usage | GPUBufferUsage.COPY_DST,
        });
        owned.push(b);
        device.queue.writeBuffer(b, 0, data);
        return b;
      };
      const shader = device.createShaderModule({ code });
      const info = await shader.getCompilationInfo();
      if (info.messages.some((m) => m.type === 'error'))
        throw new Error(info.messages.map((m) => m.message).join('\n'));
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: shader, entryPoint: 'main' },
      });
      const record = new Float32Array(3 * 44),
        u = new Uint32Array(record.buffer);
      for (let i = 0; i < 3; i++) {
        const o = i * 44;
        record.set(
          [0.25, 0.5, 0.003, 1, 0.0001, 0, 0, 0.0004, 0, 0.0009, 0, 0, 0.3, 0.5, 0.7, 0.8],
          o,
        );
        record[o + 20] = 1;
      }
      // Face: triangle stretch followed by body rotation. Body: a blend of two joints.
      u.set([0, 1, 2], 68);
      record[71] = 1;
      record.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], 72);
      u[105] = 1;
      record[108] = 0.5;
      record[109] = 0.5;
      const matrices = new Float32Array(128 * 16);
      matrices.set([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]);
      matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 16);
      const head = make(new Float32Array([0, 0, 0, 2, 0, 0, 0, 3, 0]), GPUBufferUsage.STORAGE);
      // The chunk's params as runtime.ts packs them (20 floats: count, offset, SH count, where
      // the band shapes start; the camera; four correction weights; the head's up and forward),
      // every correction and the closed mouth's points off.
      const params = new Float32Array(20);
      new Uint32Array(params.buffer).set([3, 0, 0, 9]);
      params[6] = 5;
      const inputs = [
        make(record, GPUBufferUsage.STORAGE),
        head,
        make(new Float32Array(1), GPUBufferUsage.STORAGE),
        make(matrices, GPUBufferUsage.UNIFORM),
        make(params, GPUBufferUsage.UNIFORM),
        // the head at rest and the lip band's shapes, unused with those off
        make(new Float32Array(9 + 8), GPUBufferUsage.STORAGE),
      ];
      const output = [
        make(new Float32Array(12), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
        make(new Float32Array(12), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
        make(new Float32Array(12), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
        make(new Uint32Array(3), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC),
      ];
      const groups = [inputs, output].map((buffers, i) =>
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(i),
          entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
        }),
      );
      const readback = device.createBuffer({
        size: 144,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      owned.push(readback);
      const run = async () => {
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        groups.forEach((g, i) => pass.setBindGroup(i, g));
        pass.dispatchWorkgroups(1);
        pass.end();
        for (let i = 0; i < 3; i++) encoder.copyBufferToBuffer(output[i], 0, readback, i * 48, 48);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        const values = Array.from(new Float32Array(readback.getMappedRange()));
        readback.unmap();
        return values;
      };
      const posed = await run();
      const expectedCenters = [
        [0.5, 2.25, 3.003],
        [-0.5, 2.5, 3.003],
        [0.375, 1.375, 1.503],
      ];
      const expectedCov = [
        [0.0004, 0, 0, 0.0001, 0, 0.0009],
        // the triangle stretches it 2 x 3; its shape follows the stretch capped at 1.5 (the
        // shader's STRETCH_MAX), then the joint's quarter turn swaps x and y
        [0.0009, 0, 0, 0.000225, 0, 0.0009],
        [0.000125, -0.000075, 0, 0.000125, 0, 0.0009],
      ];
      let error = 0;
      for (let i = 0; i < 3; i++) {
        for (let k = 0; k < 3; k++)
          error = Math.max(error, Math.abs(posed[i * 4 + k] - expectedCenters[i][k]));
        const cov = [
          ...posed.slice(12 + i * 4, 16 + i * 4),
          ...posed.slice(24 + i * 4, 26 + i * 4),
        ];
        for (let k = 0; k < 6; k++) error = Math.max(error, Math.abs(cov[k] - expectedCov[i][k]));
      }
      device.queue.writeBuffer(head, 0, new Float32Array(9));
      const collapsed = await run();
      for (let k = 0; k < 3; k++)
        error = Math.max(error, Math.abs(collapsed[4 + k] - expectedCenters[0][k]));
      for (const b of owned) b.destroy();
      renderer.dispose();
      return { maximumError: error, errors, samples: 3, degenerateFace: true };
    },
    {
      root: fsRoot,
      code: readFileSync(root + 'packages/character/src/aosrigSplat/bound_splat.wgsl', 'utf8'),
    },
  );
  if (process.env.GAMEABLE_CHARACTER_TEST_URL) {
    await page.goto(new URL('/gpu-test', process.env.GAMEABLE_CHARACTER_TEST_URL).href);
    const character = await page.evaluate(
      async ({ sourceRoot, url }) => {
        const root = '/@fs' + sourceRoot;
        const { WebGPURenderer, Group, PerspectiveCamera, AnimationMixer, Matrix4 } = await import(
          root + 'node_modules/three/build/three.webgpu.js'
        );
        const { GLTFLoader } = await import(
          root + 'node_modules/three/examples/jsm/loaders/GLTFLoader.js'
        );
        const { getGPUDevice } = await import(root + 'packages/splat/src/backendBuffers.ts');
        const { loadAosrigSplatBundle, parseGaussianPly } = await import(
          root + 'packages/character/src/aosrigSplat/format.ts'
        );
        const { createAosrigSplat } = await import(
          root + 'packages/character/src/aosrigSplat/runtime.ts'
        );
        const renderer = new WebGPURenderer();
        await renderer.init();
        const device = getGPUDevice(renderer);
        const errors = [];
        device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
        const bundle = await loadAosrigSplatBundle(url),
          d = bundle.descriptor;
        // Version 1: the glTF rig and its `wave`. Version 2: the skeleton's rig, stood at the bind
        // (every joint's world the inverse of its inverse bind) so the rest check holds there, and
        // the package's first clip.
        let rigRoot, clip, bones;
        if (d.version === 2) {
          const { createSomaRig, somaAnimationClip } = await import(
            root + 'packages/character/src/aosrigSplat/soma.ts'
          );
          const { skeleton, clips } = bundle.soma;
          const built = createSomaRig(skeleton);
          rigRoot = built.root;
          bones = built.bones;
          const worlds = skeleton.joints.map((j) => j.inverseBind.clone().invert());
          skeleton.joints.forEach((j, i) => {
            const local =
              j.parent < 0
                ? worlds[i].clone()
                : new Matrix4().copy(worlds[j.parent]).invert().multiply(worlds[i]);
            local.decompose(bones[i].position, bones[i].quaternion, bones[i].scale);
          });
          clip = somaAnimationClip(clips[0], skeleton);
        } else {
          const gltf = await new GLTFLoader().parseAsync(bundle.files.get('rig.glb').buffer, '');
          rigRoot = gltf.scene;
          clip = gltf.animations.find((c) => c.name === 'wave');
        }
        const make = (size) =>
          device.createBuffer({
            size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          });
        const buffers = {
          center: make(d.splatCount * 16),
          covarianceA: make(d.splatCount * 16),
          covarianceB: make(d.splatCount * 16),
          color: make(d.splatCount * 4),
        };
        const sink = {
          capacity: d.splatCount,
          buffers,
          object3D: new Group(),
          allocate: (count) => ({ offset: 0, count }),
          free() {},
          setBoundingSphere() {},
          markGaussiansChanged() {},
        };
        // The WGSL deformation is this script's subject; the TSL passes are the default.
        const runtime = await createAosrigSplat({
          bundle,
          rig: rigRoot,
          renderer,
          sink,
          deform: 'wgsl',
        });
        const camera = new PerspectiveCamera();
        camera.position.set(0, 1, 3);
        const expression = new Float32Array(runtime.mapper.dim);
        const staging = device.createBuffer({
          size: d.splatCount * 16,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const read = async () => {
          const encoder = device.createCommandEncoder();
          encoder.copyBufferToBuffer(buffers.center, 0, staging, 0, d.splatCount * 16);
          device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          const result = new Float32Array(staging.getMappedRange().slice(0));
          staging.unmap();
          return result;
        };
        runtime.render(expression, [0, 0, 0, 0], camera);
        const rest = await read();
        const ply = parseGaussianPly(bundle.files.get('character.ply'), d.splatCount);
        let maxRestError = 0;
        const axes = ['x', 'y', 'z'];
        for (let i = 0; i < d.splatCount; i++)
          for (let k = 0; k < 3; k++) {
            const expected =
              ply.data.getFloat32(i * ply.stride + ply.properties.get(axes[k]) * 4, true) +
              d.plyToCharacter[k * 4 + 3];
            maxRestError = Math.max(maxRestError, Math.abs(rest[i * 4 + k] - expected));
          }
        expression[200] = 1;
        runtime.render(expression, [0, 0.2, 0, 0.2], camera);
        const face = await read();
        let faceMoved = 0;
        for (let i = 0; i < rest.length; i++) if (Math.abs(face[i] - rest[i]) > 1e-5) faceMoved++;
        const mixer = new AnimationMixer(rigRoot);
        mixer.clipAction(clip).play();
        mixer.update(Math.min(0.4, clip.duration / 2));
        runtime.render(expression, [0, 0.2, 0, 0.2], camera);
        const posed = await read();
        let bodyMoved = 0;
        for (let i = 0; i < rest.length; i++) if (Math.abs(posed[i] - face[i]) > 1e-5) bodyMoved++;
        runtime.dispose();
        staging.destroy();
        Object.values(buffers).forEach((b) => b.destroy());
        renderer.dispose();
        return {
          version: d.version,
          splats: d.splatCount,
          maxRestError,
          faceMoved,
          bodyMoved,
          errors,
        };
      },
      { sourceRoot: fsRoot, url: process.env.GAMEABLE_CHARACTER_TEST_URL },
    );
    console.log(JSON.stringify(character));
    if (
      character.maxRestError > 1e-5 ||
      !character.faceMoved ||
      !character.bodyMoved ||
      character.errors.length
    )
      throw new Error('Exported character runtime failed');
  }
  console.log(JSON.stringify(result));
  if (result.maximumError > 1e-5 || result.errors.length)
    throw new Error('GPU deformation failed numerical acceptance');
} finally {
  await browser.close();
  await server.close();
}
