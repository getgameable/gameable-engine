// The host adapters live in the portable player. Load its real-Jolt cases without
// pulling app sources into the presentation package's composite TypeScript build.
const casesPath = '../../../examples/play/tests/predictionCases';
await import(casesPath);
