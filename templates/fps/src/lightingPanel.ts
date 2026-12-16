/**
 * `?lighting`: a tuning panel for how the scene's sun and sky light the arena splat.
 *
 * Page code, not game code: lights belong to the host, and nothing here crosses the wasm
 * boundary. Every control writes a uniform the renderer already reads (a light's own colour,
 * intensity and position, or the splat's `setLightingWeights`), so nothing rebuilds a shader
 * mid-game. **L** swaps between the relit arena and the captured one (A/B) without leaving
 * pointer lock; Esc releases the pointer to use the sliders.
 */
import type { SplatLightingWeights } from 'gameable/splat';
import type { DirectionalLight, HemisphereLight } from 'three/webgpu';

/** The lit splat: the object `engine.get('splat').add(...)` returned. */
interface LitSplat {
  setLightingWeights(weights: SplatLightingWeights): void;
}

/** What the panel starts from and tunes. */
export interface LightingPanelOptions {
  readonly splat: LitSplat;
  readonly sun: DirectionalLight;
  readonly sky: HemisphereLight;
  /** The mix the arena was added with. */
  readonly weights: Required<SplatLightingWeights>;
  /** Called after the sun moves or changes strength, to re-aim anything that follows it. */
  readonly onSunChange?: () => void;
}

/**
 * Mount the panel.
 *
 * @param options The splat, the two lights and the starting mix.
 * @returns Nothing; the panel lives as long as the page.
 */
export function mountLightingPanel(options: LightingPanelOptions): void {
  const { splat, sun, sky } = options;
  const weights = { ...options.weights };
  let relit = true;
  // The sun circles its target at a fixed distance; the panel edits its angles.
  const offset = sun.position.clone().sub(sun.target.position);
  const distance = offset.length();
  let azimuth = (Math.atan2(offset.x, offset.z) * 180) / Math.PI;
  let elevation = (Math.asin(offset.y / distance) * 180) / Math.PI;

  const root = document.createElement('div');
  root.id = 'lighting';
  root.className = 'gm-card glass';
  document.body.append(root);

  /** Push the mix into the splat: B is the captured colour, exactly. */
  function applyWeights(): void {
    splat.setLightingWeights(
      relit ? weights : { emissionWeight: 1, diffuseWeight: 0, wrap: weights.wrap },
    );
  }

  /** Put the sun at its angles, around its target. */
  function applySun(): void {
    const a = (azimuth * Math.PI) / 180;
    const e = (elevation * Math.PI) / 180;
    sun.position.set(
      sun.target.position.x + distance * Math.cos(e) * Math.sin(a),
      sun.target.position.y + distance * Math.sin(e),
      sun.target.position.z + distance * Math.cos(e) * Math.cos(a),
    );
    options.onSunChange?.();
  }

  const caps = (text: string): void => {
    const el = document.createElement('div');
    el.className = 'caps';
    el.textContent = text;
    root.append(el);
  };

  const slider = (
    label: string,
    min: number,
    max: number,
    value: number,
    set: (v: number) => void,
  ): void => {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String((max - min) / 200);
    input.value = String(value);
    const shown = document.createElement('output');
    shown.textContent = value.toFixed(2);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      shown.textContent = v.toFixed(2);
      set(v);
    });
    row.append(name, input, shown);
    root.append(row);
  };

  const color = (label: string, initial: string, set: (hex: string) => void): void => {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'color';
    input.value = initial;
    input.addEventListener('input', () => {
      set(input.value);
    });
    row.append(name, input);
    root.append(row);
  };

  // A/B: two chips, and L.
  caps('Arena');
  const ab = document.createElement('div');
  ab.className = 'chips';
  const relitChip = document.createElement('button');
  const capturedChip = document.createElement('button');
  for (const [chip, text] of [
    [relitChip, 'A · Relit'],
    [capturedChip, 'B · Captured'],
  ] as const) {
    chip.type = 'button';
    chip.className = 'gm-chip';
    chip.textContent = text;
    ab.append(chip);
  }
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = 'L swaps';
  ab.append(hint);
  root.append(ab);
  const setRelit = (on: boolean): void => {
    relit = on;
    relitChip.classList.toggle('on', on);
    capturedChip.classList.toggle('on', !on);
    applyWeights();
  };
  relitChip.addEventListener('click', () => {
    setRelit(true);
  });
  capturedChip.addEventListener('click', () => {
    setRelit(false);
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyL' && !event.repeat) setRelit(!relit);
  });

  caps('Mix');
  slider('Captured', 0, 1.5, weights.emissionWeight, (v) => {
    weights.emissionWeight = v;
    applyWeights();
  });
  slider('Scene lights', 0, 2, weights.diffuseWeight, (v) => {
    weights.diffuseWeight = v;
    applyWeights();
  });
  slider('Wrap', 0, 1, weights.wrap, (v) => {
    weights.wrap = v;
    applyWeights();
  });

  caps('Sun');
  slider('Intensity', 0, 8, sun.intensity, (v) => {
    sun.intensity = v;
    options.onSunChange?.();
  });
  slider('Azimuth', -180, 180, azimuth, (v) => {
    azimuth = v;
    applySun();
  });
  slider('Elevation', 2, 90, elevation, (v) => {
    elevation = v;
    applySun();
  });
  color('Colour', `#${sun.color.getHexString()}`, (hex) => {
    sun.color.set(hex);
  });

  caps('Sky');
  slider('Intensity', 0, 4, sky.intensity, (v) => {
    sky.intensity = v;
    options.onSunChange?.();
  });
  color('Sky', `#${sky.color.getHexString()}`, (hex) => {
    sky.color.set(hex);
  });
  color('Ground', `#${sky.groundColor.getHexString()}`, (hex) => {
    sky.groundColor.set(hex);
  });

  setRelit(true);
}
