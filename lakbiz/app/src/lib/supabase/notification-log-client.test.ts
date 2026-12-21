import { describe, it, expect } from "vitest";
import { mergeMessageHistory } from "./notification-log-client";
import type { NotificationLogEntry } from "@/lib/messaging/types";

function event(id: string, delivery: NotificationLogEntry["delivery"], sentAt: string): NotificationLogEntry {
  return {
    id,
    delivery,
    sentAt,
    channel: "api_sms",
    templateId: "job_service_due",
    recipientPhone: "0770000000",
    recipientName: "Test",
    messageBody: "Service reminder",
    contextType: "ac_job",
    contextId: "test-job",
  };
}
describe("message history", () => {
  it("retains failed and successful cloud attempts on the same day", () => {
    const failed = event("failure", "api_failed", "2026-12-21T01:00:00Z");
    const sent = event("success", "api_sent", "2026-12-21T01:01:00Z");
    const localMirror = event("mirror", "api_sent", "2026-12-21T01:01:01Z");
    expect(mergeMessageHistory([localMirror], [failed, sent]).map((row) => row.id)).toEqual([
      "success",
      "failure",
    ]);
  });
  it("retains a separate local attempt with another timestamp", () => {
    const sent = event("cloud", "api_sent", "2026-12-21T01:00:00Z");
    const local = event("local", "api_sent", "2026-12-21T01:15:00Z");
    expect(mergeMessageHistory([local], [sent]).map((row) => row.id)).toEqual(["local", "cloud"]);
  });
});
