/** Preserve SDK save metadata while room trades operate on game payloads. */
interface SaveEnvelope {
  schemaVersion: number;
  payload: unknown;
}
/**
 * @param doc Stored JSON value.
 * @returns Save envelope when present.
 */
function envelope(doc: unknown): SaveEnvelope | undefined {
  return doc !== null &&
    typeof doc === 'object' &&
    'schemaVersion' in doc &&
    Number.isInteger(doc.schemaVersion) &&
    'payload' in doc
    ? (doc as SaveEnvelope)
    : undefined;
}
/**
 * @param doc Stored value.
 * @returns The game's document.
 */
export function savePayload(doc: unknown): unknown {
  const saved = envelope(doc);
  return saved ? saved.payload : doc;
}
/**
 * @param original Stored value.
 * @param payload Traded payload.
 * @returns Stored value retaining metadata.
 */
export function withSavePayload(original: unknown, payload: unknown): unknown {
  return envelope(original) ? { ...(original as SaveEnvelope), payload } : payload;
}

/**
 * @param value Exchange give command.
 * @returns Whether the SDK opted into save envelopes.
 */
export function versionedTransfer(
  value: unknown,
): value is { __gameableSaveTransfer: true; payload: unknown } {
  return (
    value !== null &&
    typeof value === 'object' &&
    '__gameableSaveTransfer' in value &&
    value.__gameableSaveTransfer === true &&
    'payload' in value
  );
}
