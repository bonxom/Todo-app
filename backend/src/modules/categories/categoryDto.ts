import { z } from "zod";
import { referenceId } from "../../shared/utils/entitySerialization.js";
import type { ICategoryDocument } from "./category.types.js";

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/);

export const categoryDtoSchema = z.strictObject({
  id: objectIdString,
  name: z.string(),
  description: z.string().nullable(),
});

export type CategoryDto = z.infer<typeof categoryDtoSchema>;

export function toCategoryDto(
  category: ICategoryDocument | Record<string, unknown>,
): CategoryDto {
  const record = category as unknown as Record<string, unknown>;
  return categoryDtoSchema.parse({
    id: referenceId(record._id),
    name: record.name,
    description: record.description ?? null,
  });
}
