/**
 * Each thing's name over it, and its box round it: loose and fixed told apart.
 *
 * A page's switch, not a game's HUD: it shows what the world's list holds, so
 * a person can see at a glance that every thing is labelled and placed. A
 * loose thing's label is filled mint and its box drawn in mint; a fixed
 * thing's label is a quiet outline and its box a quiet grey. The look is
 * `STYLE.md`'s chip.
 */
import type { WorldThing } from '@gameable/sdk';
import {
  BufferGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Vector3,
  type Camera,
  type Object3D,
} from 'three/webgpu';

/** The labels of one world. */
export interface WorldLabels {
  /** Whether the labels and boxes are showing. */
  visible: boolean;
  /**
   * Put every label over its thing as the camera sees it now. Call once a frame while showing.
   *
   * @param camera The camera the scene is drawn with.
   */
  update(camera: Camera): void;
  /** Take the labels off the page and the boxes out of the scene. */
  dispose(): void;
}

/** The twelve edges of a unit box, as pairs of corners (bit 0 x, bit 1 y, bit 2 z). */
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

const STYLE = `
.aos-world-labels{position:fixed;inset:0;pointer-events:none;z-index:15;overflow:hidden;
  font:700 12px/1 var(--font,'Plus Jakarta Sans',-apple-system,'Segoe UI',sans-serif)}
.aos-world-label{position:absolute;left:0;top:0;transform:translate(-50%,-100%);white-space:nowrap;
  padding:6px 10px;border-radius:999px;border:1.5px solid var(--border,#2e2f36);
  background:var(--glass,rgba(28,29,34,.6));backdrop-filter:blur(10px);color:var(--muted,#9a9ba3);
  will-change:transform}
.aos-world-label.loose{background:var(--mint,#74ecc6);border-color:var(--mint,#74ecc6);
  color:var(--onmint,#0e1f1a);z-index:1}
`;

/**
 * Make the labels and boxes for a world's things.
 *
 * @param things The world's things; each label follows its thing as it moves.
 * @param scene Where the boxes are drawn.
 * @param parent The element the labels are put in; defaults to the page's body.
 * @returns The labels, hidden until `visible` is set.
 *
 * @example
 * ```ts
 * import { createWorldLabels } from 'gameable/world';
 *
 * const labels = createWorldLabels(list.things, engine.scene);
 * labels.visible = true;
 * engine.events.on('engine:frame', () => labels.update(engine.camera));
 * ```
 */
export function createWorldLabels(
  things: readonly WorldThing[],
  scene: Object3D,
  parent: HTMLElement = document.body,
): WorldLabels {
  const doc = parent.ownerDocument;
  if (doc.getElementById('aos-world-labels-style') === null) {
    const style = doc.createElement('style');
    style.id = 'aos-world-labels-style';
    style.textContent = STYLE;
    doc.head.append(style);
  }
  const layer = doc.createElement('div');
  layer.className = 'aos-world-labels';
  layer.hidden = true;
  const chips = things.map((thing) => {
    const chip = doc.createElement('div');
    chip.className = `aos-world-label ${thing.state}`;
    chip.textContent = thing.label;
    layer.append(chip);
    return chip;
  });
  parent.append(layer);

  // Two sets of lines, so loose and fixed differ in colour: 24 points a box.
  const make = (colour: number, opacity: number): LineSegments => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(new Float32Array(Math.max(1, things.length) * 72), 3),
    );
    const lines = new LineSegments(
      geometry,
      new LineBasicMaterial({ color: colour, transparent: true, opacity, depthTest: false }),
    );
    lines.frustumCulled = false;
    lines.renderOrder = 9000;
    lines.visible = false;
    lines.name = 'world-boxes';
    scene.add(lines);
    return lines;
  };
  const looseLines = make(0x74ecc6, 0.9);
  const fixedLines = make(0x9a9ba3, 0.65);
  const point = new Vector3();
  let showing = false;

  /** Write every thing's box into the two line sets. */
  const drawBoxes = (): void => {
    const loose = looseLines.geometry.getAttribute('position');
    const fixed = fixedLines.geometry.getAttribute('position');
    let l = 0;
    let f = 0;
    for (const thing of things) {
      // A piece still in its thing, or a thing that has come apart: nothing to mark.
      if (thing.away === true) continue;
      const target = thing.state === 'loose' ? loose : fixed;
      let at = thing.state === 'loose' ? l : f;
      for (const corner of EDGES) {
        target.setXYZ(
          at,
          corner & 1 ? thing.max.x : thing.min.x,
          corner & 2 ? thing.max.y : thing.min.y,
          corner & 4 ? thing.max.z : thing.min.z,
        );
        at += 1;
      }
      if (thing.state === 'loose') l = at;
      else f = at;
    }
    looseLines.geometry.setDrawRange(0, l);
    fixedLines.geometry.setDrawRange(0, f);
    loose.needsUpdate = true;
    fixed.needsUpdate = true;
  };

  return {
    get visible() {
      return showing;
    },
    set visible(on: boolean) {
      showing = on;
      layer.hidden = !on;
      looseLines.visible = on;
      fixedLines.visible = on;
    },

    update(camera) {
      if (!showing) return;
      drawBoxes();
      const width = layer.clientWidth;
      const height = layer.clientHeight;
      for (let i = 0; i < things.length; i += 1) {
        const thing = things[i];
        const chip = chips[i] as HTMLElement;
        // Just above the middle of its top.
        point.set(
          (thing.min.x + thing.max.x) / 2,
          thing.max.y + 0.06,
          (thing.min.z + thing.max.z) / 2,
        );
        point.project(camera);
        const seen =
          thing.away !== true &&
          point.z > -1 &&
          point.z < 1 &&
          Math.abs(point.x) < 1.1 &&
          Math.abs(point.y) < 1.1;
        if (!seen) {
          chip.style.display = 'none';
          continue;
        }
        chip.style.display = '';
        const x = (point.x * 0.5 + 0.5) * width;
        const y = (-point.y * 0.5 + 0.5) * height;
        chip.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      }
    },

    dispose() {
      layer.remove();
      for (const lines of [looseLines, fixedLines]) {
        lines.removeFromParent();
        lines.geometry.dispose();
        (lines.material as LineBasicMaterial).dispose();
      }
    },
  };
}
