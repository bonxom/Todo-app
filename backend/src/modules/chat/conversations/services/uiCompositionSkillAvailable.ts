import { UI_SKILL_IDS } from "../../../a2ui/index.js";
import { getSkillRegistry, SkillError } from "../../../skills/index.js";

export async function uiCompositionSkillAvailable(): Promise<boolean> {
  if (process.env.SYSTEM_SKILLS_CATALOG_ENABLED !== "true") return true;

  const registry = await getSkillRegistry();
  try {
    for (const skillId of UI_SKILL_IDS) registry.read(skillId);
    return true;
  } catch (error) {
    if (error instanceof SkillError && error.code === "SKILL_NOT_FOUND") {
      return false;
    }
    throw error;
  }
}
