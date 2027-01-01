package click.orbittodo.android.core.model

sealed interface ParentChange {
    data class CreateCategory(
        val draft: CategoryDraft,
    ) : ParentChange

    data class EditCategory(
        val id: String,
        val draft: CategoryDraft,
    ) : ParentChange

    data class DeleteCategory(
        val id: String,
    ) : ParentChange

    data class CreateProject(
        val draft: ProjectDraft,
    ) : ParentChange

    data class EditProject(
        val id: String,
        val draft: ProjectDraft,
    ) : ParentChange

    data class SetProjectStatus(
        val id: String,
        val status: ProjectStatus,
    ) : ParentChange

    data class DeleteProject(
        val id: String,
    ) : ParentChange
}
