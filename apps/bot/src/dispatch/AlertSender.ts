import { Context, Effect } from "effect";
import type { DispatchPlan } from "./EBirdAlertFormatter.js";

export type AlertMessage = DispatchPlan["message"];

export class AlertSender extends Context.Service<
  AlertSender,
  {
    send: (
      channelId: string,
      message: AlertMessage,
    ) => Effect.Effect<void, unknown>;
  }
>()("AlertSender") {}
