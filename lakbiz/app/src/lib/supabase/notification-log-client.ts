"use client";

import type { NotificationLogEntry } from "@/lib/messaging/types";
import { createBrowserClient } from "./client";

type LogRow = {
  id: string;
  channel: string;
  template_id: string | null;
  recipient_phone: string;
  recipient_name: string | null;
  message_body: string;
  context_type: string | null;
  context_id: string | null;
  status: string;
  created_at: string;
  provider_ref: string | null;
};

async function loadCloudLog(
  organizationId: string,
  limit: number,
  acOnly: boolean,
): Promise<NotificationLogEntry[] | null> {
  const supabase = createBrowserClient();
  if (!supabase) return null;

  const query = supabase
    .from("notification_log")
    .select(
      "id, channel, template_id, recipient_phone, recipient_name, message_body, context_type, context_id, status, created_at, provider_ref",
    )
    .eq("organization_id", organizationId);
  if (acOnly) query.eq("context_type", "ac_job");
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);

  if (error || !data) return null;

  return (data as LogRow[]).map((row) => ({
    id: row.id,
    channel:
      row.channel === "api_whatsapp"
        ? "api_whatsapp"
        : row.channel === "api_sms"
          ? "api_sms"
          : row.channel === "sms"
            ? "sms"
            : "whatsapp",
    templateId: (row.template_id ?? "custom") as NotificationLogEntry["templateId"],
    recipientPhone: row.recipient_phone,
    recipientName: row.recipient_name ?? "",
    messageBody: row.message_body,
    contextType:
      row.context_type === "ac_job" || row.context_type === "customer" || row.context_type === "sale"
        ? row.context_type
        : "custom",
    contextId: row.context_id ?? undefined,
    sentAt: row.created_at,
    delivery: row.status === "sent" ? "api_sent" : row.status === "opened" ? "opened" : "api_failed",
    providerRef: row.provider_ref ?? undefined,
  }));
}

export async function fetchOrgNotificationLog(
  organizationId: string,
  limit = 300,
): Promise<NotificationLogEntry[]> {
  return (await loadCloudLog(organizationId, limit, true)) ?? [];
}

export function fetchShopNotificationHistory(organizationId: string, limit = 100) {
  return loadCloudLog(organizationId, limit, false);
}

export function mergeNotificationLogs(
  local: NotificationLogEntry[],
  cloud: NotificationLogEntry[],
): NotificationLogEntry[] {
  const byKey = new Map<string, NotificationLogEntry>();
  for (const entry of [...cloud, ...local]) {
    const key = `${entry.contextId ?? ""}:${entry.templateId}:${entry.sentAt.slice(0, 10)}:${entry.recipientPhone}`;
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
}

// Preserve each server-recorded delivery attempt. Hide only a local mirror of
// a provider record with a matching reference or timestamp and outcome.
export function mergeMessageHistory(
  local: NotificationLogEntry[],
  cloud: NotificationLogEntry[],
): NotificationLogEntry[] {
  const entries = new Map(cloud.map((entry) => [entry.id, entry]));
  for (const entry of local) {
    const mirror = cloud.some(
      (server) =>
        server.channel === entry.channel &&
        server.recipientPhone === entry.recipientPhone &&
        server.templateId === entry.templateId &&
        server.contextId === entry.contextId &&
        server.delivery === entry.delivery &&
        ((entry.providerRef && entry.providerRef === server.providerRef) ||
          (server.messageBody === entry.messageBody &&
            Math.abs(Date.parse(server.sentAt) - Date.parse(entry.sentAt)) < 5000)),
    );
    if (!mirror && !entries.has(entry.id)) entries.set(entry.id, entry);
  }
  return [...entries.values()].sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
}
