package click.orbittodo.android.core.network.dto

import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.FieldChange
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.diffTaskDraft
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

private const val UNCATEGORIZED_WIRE_VALUE = "uncategorized"

fun TaskStatus.toWireValue(): String =
    when (this) {
        TaskStatus.Pending -> "pending"
        TaskStatus.InProgress -> "in-progress"
        TaskStatus.Completed -> "completed"
        TaskStatus.GivenUp -> "given-up"
    }

fun Priority.toWireValue(): String =
    when (this) {
        Priority.Low -> "Low"
        Priority.Medium -> "Medium"
        Priority.High -> "High"
    }

fun ProjectStatus.toWireValue(): String =
    when (this) {
        ProjectStatus.Active -> "active"
        ProjectStatus.Completed -> "completed"
    }

fun Instant.toWireValue(): String = toString()

fun TaskDraft.toCreateTaskPayload(): JsonObject {
    val startDate = this.startDate
    return buildJsonObject {
        put("title", title.trim())
        put("description", description)
        put("priority", priority.toWireValue())
        categoryId?.trim()?.takeIf { it.isNotEmpty() }?.let { put("categoryId", it) }
        projectId?.trim()?.takeIf { it.isNotEmpty() }?.let { put("projectId", it) }
        when {
            startDate != null -> put("startDate", startDate.toWireValue())
            !useDefaultStart -> put("startDate", JsonNull)
        }
        dueDate?.let { put("dueDate", it.toWireValue()) }
    }
}

fun TaskChange.Edit.toUpdateTaskPayload(): JsonObject {
    val normalizedAfter =
        after.copy(
            categoryId = after.categoryId?.trim()?.takeIf { it.isNotEmpty() },
            projectId = after.projectId?.trim()?.takeIf { it.isNotEmpty() },
        )
    val patch = diffTaskDraft(before = before, after = normalizedAfter)
    return buildJsonObject {
        putStringChange("title", patch.title) { it }
        putStringChange("description", patch.description, clearValue = "") { it }
        putStringChange("priority", patch.priority) { it.toWireValue() }
        putStringChange("categoryId", patch.categoryId, clearValue = UNCATEGORIZED_WIRE_VALUE) { it }
        putNullableChange("projectId", patch.projectId) { it }
        putNullableChange("startDate", patch.startDate) { it.toWireValue() }
        putNullableChange("dueDate", patch.dueDate) { it.toWireValue() }
    }
}

fun TaskStatus.toUpdateTaskPayload(): JsonObject =
    buildJsonObject {
        put("status", toWireValue())
    }

fun CategoryDraft.toCreateCategoryPayload(): JsonObject = toCategoryPayload()

fun CategoryDraft.toUpdateCategoryPayload(): JsonObject = toCategoryPayload()

fun ProjectDraft.toCreateProjectPayload(): JsonObject =
    buildJsonObject {
        put("name", name.trim())
        put("description", description)
        color?.trim()?.takeIf { it.isNotEmpty() }?.let { put("color", it) }
    }

fun ProjectDraft.toUpdateProjectPayload(status: ProjectStatus? = null): JsonObject =
    buildJsonObject {
        put("name", name.trim())
        put("description", description)
        color?.trim()?.takeIf { it.isNotEmpty() }?.let { put("color", it) }
        status?.let { put("status", it.toWireValue()) }
    }

fun ProjectStatus.toUpdateProjectStatusPayload(): JsonObject =
    buildJsonObject {
        put("status", toWireValue())
    }

private fun CategoryDraft.toCategoryPayload(): JsonObject =
    buildJsonObject {
        put("name", name.trim())
        put("description", description)
    }

private fun <T> JsonObjectBuilder.putStringChange(
    key: String,
    change: FieldChange<T>,
    clearValue: String? = null,
    encode: (T) -> String,
) {
    when (change) {
        FieldChange.Unchanged -> Unit
        FieldChange.Clear -> clearValue?.let { put(key, it) }
        is FieldChange.Set -> put(key, encode(change.value))
    }
}

private fun <T> JsonObjectBuilder.putNullableChange(
    key: String,
    change: FieldChange<T>,
    encode: (T) -> String,
) {
    when (change) {
        FieldChange.Unchanged -> Unit
        FieldChange.Clear -> put(key, JsonNull)
        is FieldChange.Set -> put(key, encode(change.value))
    }
}
