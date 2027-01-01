package click.orbittodo.android.core.network

import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.network.dto.OrbitJson
import click.orbittodo.android.core.network.dto.toCreateCategoryPayload
import click.orbittodo.android.core.network.dto.toCreateProjectPayload
import click.orbittodo.android.core.network.dto.toCreateTaskPayload
import click.orbittodo.android.core.network.dto.toUpdateCategoryPayload
import click.orbittodo.android.core.network.dto.toUpdateProjectPayload
import click.orbittodo.android.core.network.dto.toUpdateTaskPayload
import click.orbittodo.android.core.network.dto.toWireValue
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.time.Instant

class WorkspacePayloadsTest {
    @Test
    fun `wire enum values match backend constants`() {
        assertEquals("pending", TaskStatus.Pending.toWireValue())
        assertEquals("in-progress", TaskStatus.InProgress.toWireValue())
        assertEquals("completed", TaskStatus.Completed.toWireValue())
        assertEquals("given-up", TaskStatus.GivenUp.toWireValue())

        assertEquals("Low", Priority.Low.toWireValue())
        assertEquals("Medium", Priority.Medium.toWireValue())
        assertEquals("High", Priority.High.toWireValue())

        assertEquals("active", ProjectStatus.Active.toWireValue())
        assertEquals("completed", ProjectStatus.Completed.toWireValue())
        assertEquals("2026-12-31T01:00:00Z", START.toWireValue())
    }

    @Test
    fun `task create payload includes defaults and omits nullable relationships`() {
        val payload = TaskDraft(title = "Ship M1").toCreateTaskPayload()

        assertJsonEquals(
            """{"title":"Ship M1","description":"","priority":"Medium"}""",
            payload,
        )
    }

    @Test
    fun `task create payload distinguishes omitted default start from explicit null start`() {
        val omittedStartPayload =
            TaskDraft(
                title = "Ship M1",
                startDate = null,
                useDefaultStart = true,
            ).toCreateTaskPayload()

        assertJsonEquals(
            """{"title":"Ship M1","description":"","priority":"Medium"}""",
            omittedStartPayload,
        )
        assertFalse("startDate" in omittedStartPayload)

        val explicitNullStartPayload =
            TaskDraft(
                title = "Ship M1",
                startDate = null,
                useDefaultStart = false,
            ).toCreateTaskPayload()

        assertJsonEquals(
            """{"title":"Ship M1","description":"","priority":"Medium","startDate":null}""",
            explicitNullStartPayload,
        )
        assertEquals(JsonNull, explicitNullStartPayload["startDate"])

        val explicitStartPayload =
            TaskDraft(
                title = "Ship M1",
                startDate = START,
                useDefaultStart = false,
            ).toCreateTaskPayload()

        assertJsonEquals(
            """{"title":"Ship M1","description":"","priority":"Medium","startDate":"2026-12-31T01:00:00Z"}""",
            explicitStartPayload,
        )
    }

    @Test
    fun `task create payload includes explicit optional fields and never server managed fields`() {
        val draft =
            TaskDraft(
                title = "Ship M1",
                description = "Detailed notes",
                priority = Priority.High,
                categoryId = "cat-1",
                projectId = "proj-2",
                startDate = START,
                dueDate = DUE,
            )

        val payload = draft.toCreateTaskPayload()

        assertJsonEquals(
            """
            {
              "title": "Ship M1",
              "description": "Detailed notes",
              "priority": "High",
              "categoryId": "cat-1",
              "projectId": "proj-2",
              "startDate": "2026-12-31T01:00:00Z",
              "dueDate": "2026-12-31T02:30:00Z"
            }
            """.trimIndent(),
            payload,
        )
        assertEquals(
            setOf("title", "description", "priority", "categoryId", "projectId", "startDate", "dueDate"),
            payload.keys,
        )
    }

    @Test
    fun `task edit payload sends only changed fields`() {
        val before =
            Task(
                id = "task-1",
                title = "Old title",
                description = "Old description",
                status = TaskStatus.InProgress,
                priority = Priority.Medium,
                categoryId = "cat-old",
                projectId = "proj-old",
                startDate = START,
                dueDate = DUE,
            )
        val after =
            TaskDraft(
                title = "New title",
                description = "Old description",
                priority = Priority.Medium,
                categoryId = "cat-old",
                projectId = "proj-old",
                startDate = START,
                dueDate = DUE,
            )

        val payload = TaskChange.Edit(id = "task-1", before = before, after = after).toUpdateTaskPayload()

        assertJsonEquals("""{"title":"New title"}""", payload)
    }

    @Test
    fun `task edit payload clears description with empty string and nullable fields with null or uncategorized`() {
        val before =
            Task(
                id = "task-1",
                title = "Same title",
                description = "Old description",
                status = TaskStatus.InProgress,
                priority = Priority.High,
                categoryId = "cat-old",
                projectId = "proj-old",
                startDate = START,
                dueDate = DUE,
            )
        val after =
            TaskDraft(
                title = "Same title",
                description = "",
                priority = Priority.High,
                categoryId = null,
                projectId = null,
                startDate = null,
                dueDate = null,
            )

        val payload = TaskChange.Edit(id = "task-1", before = before, after = after).toUpdateTaskPayload()

        assertJsonEquals(
            """
            {
              "description": "",
              "categoryId": "uncategorized",
              "projectId": null,
              "startDate": null,
              "dueDate": null
            }
            """.trimIndent(),
            payload,
        )
    }

    @Test
    fun `task edit payload sets previously absent optional assignments and dates`() {
        val before =
            Task(
                id = "task-1",
                title = "Same title",
                description = "Same description",
                priority = Priority.Low,
                categoryId = null,
                projectId = null,
                startDate = null,
                dueDate = null,
            )
        val after =
            TaskDraft(
                title = "Same title",
                description = "Same description",
                priority = Priority.Low,
                categoryId = "cat-new",
                projectId = "proj-new",
                startDate = START,
                dueDate = DUE,
            )

        val payload = TaskChange.Edit(id = "task-1", before = before, after = after).toUpdateTaskPayload()

        assertJsonEquals(
            """
            {
              "categoryId": "cat-new",
              "projectId": "proj-new",
              "startDate": "2026-12-31T01:00:00Z",
              "dueDate": "2026-12-31T02:30:00Z"
            }
            """.trimIndent(),
            payload,
        )
    }

    @Test
    fun `restore status payload contains only in progress status`() {
        val payload = TaskStatus.InProgress.toUpdateTaskPayload()

        assertJsonEquals("""{"status":"in-progress"}""", payload)
    }

    @Test
    fun `category payloads contain only name and description`() {
        val category = CategoryDraft(name = "Work", description = "")

        assertJsonEquals(
            """{"name":"Work","description":""}""",
            category.toCreateCategoryPayload(),
        )
        assertJsonEquals(
            """{"name":"Work","description":""}""",
            category.toUpdateCategoryPayload(),
        )

        val updated = CategoryDraft(name = "Work", description = "Updated")
        assertJsonEquals(
            """{"name":"Work","description":"Updated"}""",
            updated.toUpdateCategoryPayload(),
        )
    }

    @Test
    fun `project create and update payloads exclude server owned fields`() {
        val created =
            ProjectDraft(
                name = "Launch",
                description = "",
                color = "#112233",
            )

        val createPayload = created.toCreateProjectPayload()
        assertJsonEquals(
            """{"name":"Launch","description":"","color":"#112233"}""",
            createPayload,
        )
        assertEquals(setOf("name", "description", "color"), createPayload.keys)

        val updated =
            ProjectDraft(
                name = "Launch",
                description = "Q1 release",
                color = "#112233",
            )
        val updatePayload = updated.toUpdateProjectPayload(status = ProjectStatus.Completed)
        assertJsonEquals(
            """{"name":"Launch","description":"Q1 release","color":"#112233","status":"completed"}""",
            updatePayload,
        )
        assertEquals(setOf("name", "description", "color", "status"), updatePayload.keys)
        assertJsonEquals(
            """{"name":"Launch","description":"Q1 release","color":"#112233"}""",
            updated.toUpdateProjectPayload(),
        )
    }

    private fun assertJsonEquals(
        expected: String,
        actual: JsonObject,
    ) {
        assertEquals(OrbitJson.parseToJsonElement(expected), actual)
    }

    companion object {
        private val START: Instant = Instant.parse("2026-12-31T01:00:00Z")
        private val DUE: Instant = Instant.parse("2026-12-31T02:30:00Z")
    }
}
