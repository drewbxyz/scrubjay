import { Effect, Schema, SchemaGetter } from "effect";
import { deliveryStatuses } from "../db/schema.js";

const NonEmpty = Schema.NonEmptyString;
const ChannelId = Schema.String.check(Schema.isPattern(/^\d{17,20}$/));
const StateCode = Schema.String.check(
  Schema.isPattern(/^[A-Z]{2}-[A-Z0-9]{1,10}$/),
);
const OptionalText = Schema.optionalKey(NonEmpty);
const DateField = Schema.DateFromString;

export const ChannelPath = Schema.Struct({ channelId: ChannelId });
export const CountyPath = Schema.Struct({ stateCode: StateCode });

export const ListSubscriptionsQuery = Schema.Struct({
  channelId: Schema.optionalKey(ChannelId),
  stateCode: OptionalText,
});
export const CreateSubscriptionBody = Schema.Struct({ regionCode: NonEmpty });
const regionFields = { countyCode: NonEmpty, stateCode: NonEmpty };
export const SubscriptionKey = Schema.Struct(regionFields);
export const UpdateSubscriptionBody = Schema.Struct({
  ...regionFields,
  active: Schema.Boolean,
});

const Subscription = Schema.Struct({
  ...regionFields,
  active: Schema.Boolean,
  channelId: NonEmpty,
  lastUpdated: DateField,
});
const Subscriptions = Schema.Array(Subscription);
export const ListSubscriptionsResponse = Schema.Struct({
  subscriptions: Subscriptions,
});
export const UpdatedSubscriptionResponse = Schema.Struct({
  subscription: Subscription,
});
export const CreatedSubscriptionResponse = Schema.Struct({
  created: Schema.Boolean,
});
export const DeletedResponse = Schema.Struct({ deleted: Schema.Literal(true) });

export const AddFilterBody = Schema.Struct({
  commonName: Schema.Trim.check(Schema.isMinLength(1)),
});
export const DeleteFilterQuery = Schema.Struct({ commonName: NonEmpty });
export const AddedFilterResponse = Schema.Struct({ added: Schema.Boolean });
export const ListFiltersResponse = Schema.Struct({
  filters: Schema.Array(Schema.Struct({
    channelId: NonEmpty,
    commonName: NonEmpty,
  })),
});

export const RegionsResponse = Schema.Struct({
  regions: Schema.Array(Schema.Struct({
    stateCode: NonEmpty,
    subscriptions: Subscriptions,
  })),
});

const IntegerFromQuery = Schema.String.pipe(
  Schema.decodeTo(Schema.Int, {
    decode: SchemaGetter.transform(Number),
    encode: SchemaGetter.transform(String),
  }),
);
const paginationFields = {
  limit: IntegerFromQuery.check(
    Schema.isBetween({ minimum: 1, maximum: 200 }),
  ).pipe(Schema.withDecodingDefaultKey(Effect.succeed("50"))),
  offset: IntegerFromQuery.check(Schema.isGreaterThanOrEqualTo(0)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed("0")),
  ),
};

const utcDate = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?Z$/;
const Since = Schema.String.check(
  Schema.isPattern(utcDate),
  Schema.makeFilter((value) => {
    const milliseconds = Date.parse(value);
    return !Number.isNaN(milliseconds) &&
      new Date(milliseconds).toISOString().slice(0, 10) === value.slice(0, 10);
  }),
);
export const ListObservationsQuery = Schema.Struct({
  ...paginationFields,
  stateCode: OptionalText,
  countyCode: OptionalText,
  since: Schema.optionalKey(Since),
  speciesCode: OptionalText,
});
const sightingFields = {
  audioCount: Schema.Int,
  comName: Schema.String,
  county: Schema.String,
  createdAt: DateField,
  howMany: Schema.Int,
  locationName: Schema.String,
  locId: Schema.String,
  obsDt: DateField,
  photoCount: Schema.Int,
  sciName: Schema.String,
  speciesCode: Schema.String,
  state: Schema.String,
  subId: Schema.String,
  videoCount: Schema.Int,
};
export const ListObservationsResponse = Schema.Struct({
  hasMore: Schema.Boolean,
  observations: Schema.Array(Schema.Struct({
    ...sightingFields,
    countyCode: Schema.String,
    obsReviewed: Schema.Boolean,
    obsValid: Schema.Boolean,
    stateCode: Schema.String,
  })),
});

const DeliveryStatus = Schema.Literals(deliveryStatuses);
export const ListDeliveriesQuery = Schema.Struct({
  ...paginationFields,
  alertId: OptionalText,
  channelId: Schema.optionalKey(ChannelId),
  status: Schema.optionalKey(DeliveryStatus),
});
export const ListDeliveriesResponse = Schema.Struct({
  hasMore: Schema.Boolean,
  deliveries: Schema.Array(Schema.Struct({
    alertId: Schema.String,
    channelId: Schema.String,
    detail: Schema.NullOr(Schema.String),
    id: Schema.Int,
    kind: Schema.String,
    sentAt: Schema.NullOr(DateField),
    status: DeliveryStatus,
  })),
});

export const PendingAlertsResponse = Schema.Struct({
  alerts: Schema.Array(Schema.Struct({
    ...sightingFields,
    channelId: Schema.String,
    isPrivate: Schema.Boolean,
    recentlyConfirmed: Schema.Boolean,
  })),
});

const GuildChannel = Schema.Struct({ id: NonEmpty, name: Schema.String });
const Guild = Schema.Struct({
  channels: Schema.Array(GuildChannel),
  id: NonEmpty,
  name: Schema.String,
});
export const GuildsResponse = Schema.Struct({ guilds: Schema.Array(Guild) });
export type Guild = typeof Guild.Type;

export const CountyList = Schema.Array(Schema.Struct({
  code: NonEmpty,
  name: NonEmpty,
}));
export const CountiesResponse = Schema.Struct({ counties: CountyList });
