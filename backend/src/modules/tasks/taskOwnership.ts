import { categoryQueries } from "../categories/index.js";
import { projectQueries } from "../projects/index.js";

export async function ownedTaskFilter(
  ownerId: string,
): Promise<Record<string, unknown>> {
  const [categories, projects] = await Promise.all([
    categoryQueries.findOwnedCategoryIds(ownerId),
    projectQueries.findOwnedProjectIds(ownerId),
  ]);
  return {
    $or: [
      {
        categoryId: { $in: categories },
        $or: [{ projectId: null }, { projectId: { $in: projects } }],
      },
      { categoryId: null, projectId: { $in: projects } },
    ],
  };
}
