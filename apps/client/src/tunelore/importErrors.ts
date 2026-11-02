import type { AlertMessage } from "../services/redux/modules/message/reducer";

// Upstream only alerted on ALREADY_IMPORTING and IMPORT_INIT_FAILED; every other failed upload
// (413 from the tunnel, multer limits, network) left the Import button silent.
export function uploadFailedMessage(e: any): AlertMessage {
  const status: number | undefined = e?.response?.status;
  if (status === 413) {
    return {
      level: "error",
      message: "The upload is too large, import fewer files at once",
    };
  }
  if (status) {
    return {
      level: "error",
      message: `The upload failed (HTTP ${status}), try fewer files at once`,
    };
  }
  return {
    level: "error",
    message: "The upload failed, check your connection and try again",
  };
}
