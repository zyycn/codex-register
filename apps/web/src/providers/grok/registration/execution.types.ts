import type { GrokDeliveryPolicy, GrokFlow } from "../shared/grok.types";

export interface GrokExecutionCommand {
  flow: GrokFlow;
  count: number;
  sourceAccountId?: string;
  deliveryPolicy: GrokDeliveryPolicy;
}

export interface GrokExecutionReceipt {
  id: string;
  kind: "job" | "batch";
  status: string;
}
