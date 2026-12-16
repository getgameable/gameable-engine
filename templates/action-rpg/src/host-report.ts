import type { LeverId, XrView } from 'gameable/xr';
import type { ActionHud } from './hud';

/** What a test or a measurement reads. */
export interface ActionReport {
  phase: string;
  focus: number;
  heroes: { id: string; entity: number; package: boolean; drawn: boolean; measures: unknown }[];
  bytes: number;
  total: number;
  firstHeroMs?: number;
  readyMs?: number;
  camera: () => number[];
  hud: () => ActionHud | null;
  tell: (line: string) => void;
  tick: (n: number) => Promise<void>;
  press: (code: string) => void;
  /** Headsets and the phone's room: the test rig's hooks. */
  xr?: {
    presenting: () => {
      mode: string | null;
      view: string;
      eyes: number;
      fps: number;
      points: number;
      tunnelOpen: number;
    };
    enter: (mode: 'vr' | 'ar', view?: XrView) => Promise<void>;
    exit: () => Promise<void>;
    place: () => boolean;
    panel: () => { id: string; label: string; position: [number, number, number] }[];
    panelAngles: () => {
      id: string;
      label: string;
      below: number;
      side: number;
      left: number;
      right: number;
    }[];
    levers: () => Record<string, string>;
    setLever: (id: LeverId, setting: string) => Promise<boolean>;
    turnMode: () => 'smooth' | 'steps';
    runSpeedTest: () => Promise<unknown>;
    leftByItself: () => string | null;
    togglePanel: () => void;
    panelOpen: () => boolean;
    head: () => [number, number, number];
    rigYaw: () => number;
  };
  release: (code: string) => void;
  /** Paint an entity's character (a measurement of the host's tint); true when something was repainted. */
  paint?: (entity: number) => boolean;
  error?: string;
}

declare global {
  interface Window {
    __ACTION__?: ActionReport;
    __AOS_XR__?: ActionReport['xr'];
    __AOS_READY__?: { mode: string; backend: string };
    __AOS_ERROR__?: string;
  }
}
