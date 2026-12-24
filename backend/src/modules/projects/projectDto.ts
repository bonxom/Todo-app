import { z } from "zod";
import { referenceId } from "../../shared/utils/entitySerialization.js";

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/);

export const projectDtoSchema = z.strictObject({
  id: objectIdString,
  name: z.string(),
  description: z.string().nullable(),
  color: z.string(),
  status: z.enum(["active", "completed"]),
});

export type ProjectDto = z.infer<typeof projectDtoSchema>;

export function toProjectDto(project: Record<string, unknown>): ProjectDto {
  return projectDtoSchema.parse({
    id: referenceId(project._id),
    name: project.name,
    description: project.description ?? null,
    color: project.color,
    status: project.status,
  });
}
