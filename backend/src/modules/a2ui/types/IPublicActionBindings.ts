import type { ContextualActionBinding } from "./IContextualUi.js";
import type { UiActionBinding } from "./IUiAction.js";
import type { FormActionBinding } from "./IUiForm.js";

export type PublicContextualActionBinding =
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.create" | "project.create" | "category.create";
      formKey: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.update" | "project.update" | "category.update";
      targetId: string;
      formKey: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: "task.update";
      targetId: string;
      expectedUpdatedAt: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name:
        | "project.update"
        | "category.update"
        | "task.delete"
        | "project.delete"
        | "category.delete";
      targetId: string;
      summary: ContextualActionBinding["summary"];
    };

export type PublicAnyActionBinding =
  UiActionBinding | FormActionBinding | PublicContextualActionBinding;
