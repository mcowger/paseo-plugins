import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { exposureSchema, serviceRefSchema } from "./exposures.js";

export const listExposuresRpc = defineRpc({
  name: "frp.exposures.list",
  input: z.object({}),
  output: z.object({ exposures: z.array(exposureSchema) }),
});

/**
 * Exposes a workspace service, starting it first when `start` is set. The port is resolved on the
 * server, never taken from the client.
 */
export const exposeRpc = defineRpc({
  name: "frp.exposures.open",
  input: serviceRefSchema.extend({ start: z.boolean().optional() }),
  output: z.object({ exposure: exposureSchema }),
});

export const closeExposureRpc = defineRpc({
  name: "frp.exposures.close",
  input: serviceRefSchema,
  output: z.object({ closed: z.boolean() }),
});

export const startServiceRpc = defineRpc({
  name: "frp.services.start",
  input: serviceRefSchema,
  output: z.object({}),
});

/** Closes the service's exposure, then stops the service. */
export const stopServiceRpc = defineRpc({
  name: "frp.services.stop",
  input: serviceRefSchema,
  output: z.object({}),
});
