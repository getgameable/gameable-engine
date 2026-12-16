import { Group, Object3D, SpotLight } from 'three/webgpu';
import type { SpotLightCmd } from '@gameable/sdk';

/** Entity-owned lights; camera parenting keeps the beam aligned with pitched view. */
export class SpotLights {
  private readonly lights = new Map<number, SpotLight>();
  constructor(
    private readonly camera: Object3D,
    private readonly scene?: Object3D,
  ) {}
  set(command: SpotLightCmd, root: Group): void {
    let light = this.lights.get(command.entity);
    if (!light) {
      light = new SpotLight();
      light.target.position.set(0, 0, -1);
      light.add(light.target);
      this.lights.set(command.entity, light);
    }
    if (command.cameraAttached && !this.camera.parent) this.scene?.add(this.camera);
    (command.cameraAttached ? this.camera : root).add(light);
    light.color.setRGB(command.color.x, command.color.y, command.color.z);
    light.intensity = command.intensity;
    light.distance = command.radius;
    light.angle = Math.min(Math.PI / 2, (command.angle * Math.PI) / 180);
    light.penumbra = command.penumbra;
    light.visible = command.enabled;
  }
  remove(entity: number): void {
    const light = this.lights.get(entity);
    if (!light) return;
    light.removeFromParent();
    light.dispose();
    this.lights.delete(entity);
  }
}
