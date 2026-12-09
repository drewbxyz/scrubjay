import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { InteractionsRegistry, InteractionsRegistryLive } from "dfx/gateway";
import { Cause, Effect, Layer, Option } from "effect";
import { filterInteractions } from "./commands/FilterCommand.ts";
import { InteractionCallbacksLive } from "./commands/InteractionResponse.ts";
import { pingInteractions } from "./commands/PingCommand.ts";
import { subscriptionInteractions } from "./commands/SubscriptionCommand.ts";
import { supportInteractions } from "./commands/SupportCommand.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { FilterReactionsLive } from "./filters/FilterReactions.ts";
import { TaxonomyLive } from "./filters/Taxonomy.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { WorkersLive } from "./Workers.ts";

const CommandsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* InteractionsRegistry;
    const subscriptions = yield* subscriptionInteractions;
    const filters = yield* filterInteractions;
    const support = yield* supportInteractions;
    yield* registry.register(
      pingInteractions
        .concat(subscriptions)
        .concat(filters)
        .concat(support)
        .catchAllCause((cause) => {
          if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
          if (
            Option.getOrUndefined(Cause.findErrorOption(cause))?._tag ===
            "UnsupportedInteraction"
          )
            return Effect.void;
          return Effect.logError("Failed to process Discord command", cause);
        }),
    );
  }),
).pipe(
  Layer.provide(
    InteractionsRegistryLive.pipe(Layer.provide(InteractionCallbacksLive)),
  ),
);

export const BotLive = Layer.merge(
  Layer.merge(CommandsLive, FilterReactionsLive).pipe(
    Layer.provide(TaxonomyLive),
  ),
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide(WorkersLive.pipe(Layer.provide(AlertSenderLive))),
  Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
);
