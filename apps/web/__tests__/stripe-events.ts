import type Stripe from "stripe";

type Fields<T> = T extends readonly (infer Element)[]
  ? Fields<Element>[]
  : T extends object
    ? { [K in keyof T]?: Fields<T[K]> }
    : T;

type EventInput<T, Kind extends Stripe.Event["type"]> = {
  id?: string;
  type?: Kind;
  created?: number;
  data?: { object: Fields<T>; previous_attributes?: Fields<T> };
};

// Keep nested fields type-checked while only populating the payload read by the test.
function eventFactory<T, Kind extends Stripe.Event["type"]>(
  defaults: Required<EventInput<T, Kind>>,
) {
  return (overrides: EventInput<T, Kind> = {}) =>
    ({
      object: "event",
      api_version: "2025-03-31.basil",
      livemode: false,
      pending_webhooks: 0,
      request: { id: null, idempotency_key: null },
      ...defaults,
      ...overrides,
    }) as Stripe.Event;
}

export const invoiceEvent = eventFactory<
  Stripe.Invoice,
  "invoice.paid" | "invoice.payment_succeeded"
>({
  id: "evt_invoice_test",
  type: "invoice.paid",
  created: 1_700_000_500,
  data: {
    object: {
      id: "in_test",
      customer: "cus_test",
      created: 1_700_000_000,
      status: "paid",
    },
  },
});

export const checkoutCompletedEvent = eventFactory<
  Stripe.Checkout.Session,
  "checkout.session.completed"
>({
  id: "evt_checkout_test",
  type: "checkout.session.completed",
  created: 1_700_000_500,
  data: { object: { id: "cs_test", customer: "cus_test", status: "complete" } },
});

export const subscriptionEvent = eventFactory<
  Stripe.Subscription,
  "customer.subscription.created" | "customer.subscription.updated"
>({
  id: "evt_test",
  type: "customer.subscription.updated",
  created: 1,
  data: {
    object: {
      id: "sub_test",
      customer: "cus_test",
      status: "trialing",
      trial_end: null,
    },
    previous_attributes: {},
  },
});
