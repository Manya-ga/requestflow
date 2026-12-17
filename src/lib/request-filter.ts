import type { Request, Status } from "./types";

export function filterRequests(requests: Request[], query: string, status: Status | "ALL"): Request[] {
  const normalized = query.trim().toLowerCase();
  return requests.filter((request) =>
    (status === "ALL" || request.status === status) &&
    (request.title + " " + request.id + " " + request.description).toLowerCase().includes(normalized),
  );
}
