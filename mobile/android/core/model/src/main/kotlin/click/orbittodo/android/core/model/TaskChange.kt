package click.orbittodo.android.core.model

sealed interface TaskChange {
    data class Create(
        val draft: TaskDraft,
    ) : TaskChange

    data class Edit(
        val id: String,
        val before: Task,
        val after: TaskDraft,
    ) : TaskChange

    data class Transition(
        val id: String,
        val action: TaskAction,
    ) : TaskChange

    data class Delete(
        val id: String,
    ) : TaskChange
}
