import { z } from "zod";
import { objectIdSchema } from "../../shared/validations/commonValidation.js";

export const integrationProviderSchema = z.enum(["google", "microsoft"]);

export const providerParamSchema = z.object({
  provider: integrationProviderSchema,
});

export const connectionIdParamSchema = z.object({
  connectionId: objectIdSchema("connectionId"),
});

export const connectBodySchema = z
  .object({
    requestedServices: z
      .array(z.string().trim().min(1).max(64))
      .max(10)
      .optional(),
    returnPath: z.string().max(2048).optional(),
  })
  .strict();

const serviceToggleSchema = z.object({ enabled: z.boolean() }).strict();

export const servicesBodySchema = z
  .object({
    services: z
      .object({
        gmail: serviceToggleSchema.optional(),
        outlook: serviceToggleSchema.optional(),
        teams: serviceToggleSchema.optional(),
      })
      .strict()
      .refine(
        (services) =>
          services.gmail !== undefined ||
          services.outlook !== undefined ||
          services.teams !== undefined,
        { message: "At least one service toggle is required" },
      ),
  })
  .strict();

export type IntegrationProviderName = z.infer<typeof integrationProviderSchema>;
export type ProviderParam = z.infer<typeof providerParamSchema>;
export type ConnectionIdParam = z.infer<typeof connectionIdParamSchema>;
export type ConnectBody = z.infer<typeof connectBodySchema>;
export type ServicesBody = z.infer<typeof servicesBodySchema>;
