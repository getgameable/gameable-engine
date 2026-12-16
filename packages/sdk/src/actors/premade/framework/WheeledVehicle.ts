import { mesh, sphere } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorClass } from '../../types';
import { vehicleMovement } from '../components/vehicleMovement';
import { vehicleSettings, type VehicleOptions } from '../components/vehicleSettings';
import { vehicleOptionsMeta } from '../components/vehicleMetadata';
import { cameraArm } from '../components/cameraArm';
import { cameraComponent } from '../components/camera';
import { vehicleWheelVisuals } from './vehicleWheelVisuals';

/**
 * Handling overrides and manifest visual ids; empty ids use chassis debug geometry.
 *
 * @example const props: WheeledVehicleProps = { handling: 'drift', asset: 'car', wheelAsset: 'wheel' };
 */
export interface WheeledVehicleProps extends VehicleOptions {
  asset?: string;
  wheelAsset?: string;
}
/**
 * Possessable four-wheel arcade car. Authority simulation; no client prediction yet.
 *
 * @example const car = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 1, z: 0 }, props: { handling: 'grippy', maxSpeed: 30 } });
 */
export const WheeledVehicle: ActorClass<WheeledVehicleProps> = defineActor<WheeledVehicleProps>(
  'WheeledVehicle',
  {
    description:
      'Possessable four-wheel car with heading-following chase camera. Arcade handling, authority-simulated; no client prediction yet. Four raycast wheels only; visuals use manifest ids.',
    category: 'Framework',
    props: {
      ...Object.fromEntries(Object.keys(vehicleOptionsMeta).map((key) => [key, null])),
      handling: 'arcade',
      asset: '',
      wheelAsset: '',
    },
    propsMeta: {
      ...Object.fromEntries(
        Object.entries(vehicleOptionsMeta).map(([key, meta]) => [
          key,
          { ...meta, optional: key !== 'handling', nullable: key !== 'handling' },
        ]),
      ),
      asset: { description: 'Chassis manifest mesh id; empty uses debug chassis.', type: 'string' },
      wheelAsset: {
        description:
          'Wheel manifest mesh id, model axle along local X; empty uses primitive wheels.',
        type: 'string',
      },
    },
    components: {
      root: vehicleMovement((pawn) => pawn.props),
      visual: mesh('', { collision: 'none' }),
      wheel0: sphere([0.34], { collision: 'none' }),
      wheel1: sphere([0.34], { collision: 'none' }),
      wheel2: sphere([0.34], { collision: 'none' }),
      wheel3: sphere([0.34], { collision: 'none' }),
      wheels: vehicleWheelVisuals(),
      arm: cameraArm(6, { offset: [0, 1.5, 0], usePawnControlRotation: false, lagSpeed: 8 }),
      camera: cameraComponent({ attach: 'arm', fov: 75, rotation: { x: 0, y: 1, z: 0, w: 0 } }),
    },
    configureComponents(props) {
      const settings = vehicleSettings(props);
      return {
        root: {
          body: {
            shape: 'box',
            kind: 'dynamic',
            dims: settings.halfExtents,
            mass: settings.mass,
            collision: 'Vehicle',
            flags: { ccd: true, reportContacts: true },
          },
        },
        visual: { asset: props.asset || undefined },
        wheel0: {
          asset: props.wheelAsset || undefined,
          placeholder: { shape: 'sphere', dims: [settings.wheels[0].radius] },
          scale: props.wheelAsset ? [1, 1, 1] : [0.45, 1, 1],
        },
        wheel1: {
          asset: props.wheelAsset || undefined,
          placeholder: { shape: 'sphere', dims: [settings.wheels[1].radius] },
          scale: props.wheelAsset ? [1, 1, 1] : [0.45, 1, 1],
        },
        wheel2: {
          asset: props.wheelAsset || undefined,
          placeholder: { shape: 'sphere', dims: [settings.wheels[2].radius] },
          scale: props.wheelAsset ? [1, 1, 1] : [0.45, 1, 1],
        },
        wheel3: {
          asset: props.wheelAsset || undefined,
          placeholder: { shape: 'sphere', dims: [settings.wheels[3].radius] },
          scale: props.wheelAsset ? [1, 1, 1] : [0.45, 1, 1],
        },
      };
    },
  },
);
markPremadeActor(WheeledVehicle);
