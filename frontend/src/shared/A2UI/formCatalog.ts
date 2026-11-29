import { Catalog } from "@a2ui/web_core/v0_9";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "@/shared/types/A2UI/uiForm";
import { CatalogRegistry } from "./catalogRegistry";
import {
  createFormComponents,
  type FormFieldChangeHandler,
} from "./formComponents";
import { formDataModelSchema, validateFormPayload } from "./formSchema";

export function createFormRegistry(options?: {
  onFieldChange?: FormFieldChangeHandler;
}): CatalogRegistry {
  const formCatalog = new Catalog(
    UI_INTERACTIVE_V2_CATALOG_ID,
    "v0.9",
    createFormComponents(options),
  );

  return new CatalogRegistry().register({
    catalog: formCatalog,
    actions: ["dispatch"],
    validatePayload: validateFormPayload,
    validate: (data) => {
      formDataModelSchema.parse(data);
    },
  });
}

export const formRegistry = createFormRegistry();
