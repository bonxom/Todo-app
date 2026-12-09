import { Catalog } from "@a2ui/web_core/v0_9";
import { UI_INTERACTIVE_V3_CATALOG_ID } from "@/shared/types/A2UI/contextualUi";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "@/shared/types/A2UI/uiForm";
import { CatalogRegistry } from "./catalogRegistry";
import {
  contextualDataModelSchema,
  validateContextualPayload,
} from "./contextualSchema";
import {
  createFormComponents,
  type AnyFormFieldChangeHandler,
  type ContextualFieldChangeHandler,
  type FormFieldChangeHandler,
  type FormFieldValidityHandler,
} from "./formComponents";
import { formDataModelSchema, validateFormPayload } from "./formSchema";

export function createFormRegistry(options?: {
  onFieldChange?: FormFieldChangeHandler;
}): CatalogRegistry {
  const formCatalog = new Catalog(
    UI_INTERACTIVE_V2_CATALOG_ID,
    "v0.9",
    createFormComponents({
      catalogVersion: "v2",
      onFieldChange: options?.onFieldChange as
        AnyFormFieldChangeHandler | undefined,
    }),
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

export function createContextualFormRegistry(options?: {
  onFieldChange?: ContextualFieldChangeHandler;
  onFieldValidityChange?: FormFieldValidityHandler;
}): CatalogRegistry {
  const contextualCatalog = new Catalog(
    UI_INTERACTIVE_V3_CATALOG_ID,
    "v0.9",
    createFormComponents({
      catalogVersion: "v3",
      onFieldChange: options?.onFieldChange as
        AnyFormFieldChangeHandler | undefined,
      onFieldValidityChange: options?.onFieldValidityChange,
    }),
  );

  return new CatalogRegistry().register({
    catalog: contextualCatalog,
    actions: ["dispatch"],
    validatePayload: validateContextualPayload,
    validate: (data) => {
      contextualDataModelSchema.parse(data);
    },
  });
}

export const formRegistry = createFormRegistry();
export const contextualFormRegistry = createContextualFormRegistry();
