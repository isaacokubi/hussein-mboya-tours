import MpesaCallbackEvent from "../models/MpesaCallbackEvent.js";

// The unique event key is required for callback deduplication even when
// automatic Mongoose index creation is disabled by the deployment.
export async function migrateMpesaCallbackInboxIndexes() {
  await MpesaCallbackEvent.createIndexes();
}
