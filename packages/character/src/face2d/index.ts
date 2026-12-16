/**
 * A drawn face (`face2d.json`): a cartoon eye and mouth as pictures on the head, one shape at a time.
 * See drawnFace.ts.
 */
export {
  ARKIT_52,
  arkitWeights,
  bendPoint,
  BlinkTimer,
  createDrawnFace,
  DEPTH_LEAD,
  featherAlpha,
  featureGeometry,
  parseDrawnFace,
  spriteEyeWeights,
  spriteMouthWeights,
  type DrawnFace,
  type DrawnFaceFile,
  type DrawnFaceOptions,
  type DrawnFaceSpeech,
  type DrawnFeature,
  type FaceWeights,
} from './drawnFace.js';
export { planMouth, mouthAt, type LipFrame, type MouthPlan } from './spriteLipSync.js';
export { PoseStepper, ExpressionLatch, type MotionSettings } from './spriteMotion.js';
