import type { Request } from "./types";

export type RequestStats = {
  total: number;
  draft: number;
  submitted: number;
  approved: number;
  rejected: number;
  cancelled: number;
  processing: number;
  onHold: number;
  fulfilled: number;
};

/** Calculate dashboard totals only from records returned by the authorized API call. */
export function getRequestStats(requests: Pick<Request, "status">[]): RequestStats {
  return {
    total: requests.length,
    draft: requests.filter((request) => request.status === "DRAFT").length,
    submitted: requests.filter((request) => request.status === "SUBMITTED").length,
    approved: requests.filter((request) => request.status === "APPROVED").length,
    rejected: requests.filter((request) => request.status === "REJECTED").length,
    cancelled: requests.filter((request) => request.status === "CANCELLED").length,
    processing: requests.filter((request) => request.status === "PROCESSING").length,
    onHold: requests.filter((request) => request.status === "ON_HOLD").length,
    fulfilled: requests.filter((request) => request.status === "FULFILLED").length,
  };
}
