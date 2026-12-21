import type { ACJob } from "@/lib/store/types";
import type { Sale } from "@/lib/store/types";
import type { BusinessInfo } from "@/lib/invoice";
import type { InvoiceLineItem } from "@/lib/job-invoice";

export type MessageChannel = "whatsapp" | "sms" | "api_sms" | "api_whatsapp";

export type MessageTemplateId =
  | "bill_receipt"
  | "sales_quote"
  | "credit_reminder"
  | "payment_thanks"
  | "job_invoice"
  | "job_quote"
  | "job_deposit"
  | "job_scheduled"
  | "job_installed"
  | "job_service_due"
  | "job_service_due_upcoming"
  | "job_service_due_today"
  | "job_service_due_owner"
  | "job_service_due_technician"
  | "job_service_complete_next"
  | "job_completed"
  | "job_assignee_dispatch"
  | "subscription_renewal_reminder"
  | "custom";

export type MessageContextType = "sale" | "customer" | "ac_job" | "custom";

export type MessageVariables = Record<string, string | number | undefined>;

export type MessageContext =
  | {
      type: "sale";
      sale: Sale;
      business: BusinessInfo;
      customerName?: string;
    }
  | {
      type: "customer";
      customerName: string;
      creditBalance?: number;
      business: BusinessInfo;
    }
  | {
      type: "ac_job";
      job: ACJob;
      business: BusinessInfo;
      /** Itemized invoiceable lines, when the caller already has them on
       * hand (job-invoice-view.tsx does) -- lets the "job_invoice" template
       * render the real per-line breakdown instead of always falling back
       * to job.quotedAmount as one flat line. Optional: every other ac_job
       * caller (Jobs list, Schedule, the service-due panel) doesn't fetch
       * job_items just to open a status-update message, and the flat-total
       * fallback in buildJobInvoiceText is still a correct invoice, just
       * not itemized. */
      items?: InvoiceLineItem[];
      paidAfterDeposit?: number;
    }
  | {
      type: "custom";
      business: BusinessInfo;
      customerName?: string;
    };

export type MessageTemplate = {
  id: MessageTemplateId;
  icon: string;
  labelEn: string;
  labelSi: string;
  category: "sales" | "credit" | "jobs" | "general";
  en: string;
  si: string;
};

export type NotificationSettings = {
  defaultChannel: MessageChannel;
  preferredLanguage: "si" | "en";
  autoPromptOnJobStatus: boolean;
  smsSenderId: string;
  /** Daily cron sends Text.lk SMS for jobs due within N days (when enabled) */
  autoSendServiceDueSms: boolean;
  /** @deprecated use serviceDueRemindDays */
  serviceDueRemindDaysBefore: number;
  /** Days before due to send (0 = on service day) */
  serviceDueRemindDays: number[];
  /** @deprecated platform policy — use PlatformMessagingPolicy.serviceDueRepeatDays */
  serviceDueRepeatDays?: number;
  /** Shop owner mobile — WhatsApp/SMS alerts for service due */
  ownerPhone: string;
  /** Default technician mobile for job alerts */
  technicianPhone: string;
  notifyCustomerOnServiceDue: boolean;
  /** Notify owner when service is due (cron) */
  notifyOwnerOnServiceDue: boolean;
  notifyTechnicianOnServiceDue: boolean;
  /** Default days until next service when marking service done */
  defaultServiceIntervalDays: number;
  /** SMS customer immediately after service done with next due date */
  autoSendOnServiceComplete: boolean;
};

export type NotificationLogEntry = {
  id: string;
  channel: MessageChannel;
  templateId: MessageTemplateId;
  recipientPhone: string;
  recipientName: string;
  messageBody: string;
  contextType: MessageContextType;
  contextId?: string;
  sentAt: string;
  delivery: "opened" | "api_sent" | "api_failed";
  providerRef?: string;
};

export type SendMessageResult = {
  ok: boolean;
  channel: MessageChannel;
  url?: string;
  error?: string;
  providerRef?: string;
};
