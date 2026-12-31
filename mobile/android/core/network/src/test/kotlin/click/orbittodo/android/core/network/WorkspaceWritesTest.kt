package click.orbittodo.android.core.network

import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.network.dto.toCreateCategoryPayload
import click.orbittodo.android.core.network.dto.toCreateProjectPayload
import click.orbittodo.android.core.network.dto.toCreateTaskPayload
import click.orbittodo.android.core.network.dto.toDomain
import click.orbittodo.android.core.network.dto.toUpdateCategoryPayload
import click.orbittodo.android.core.network.dto.toUpdateProjectPayload
import click.orbittodo.android.core.network.dto.toUpdateTaskPayload
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class WorkspaceWritesTest {
    private lateinit var fixture: WorkspaceFixture

    @Before
    fun setUp() {
        fixture = WorkspaceFixture()
    }

    @After
    fun tearDown() {
        fixture.shutdown()
    }

    @Test
    fun `create and update task send allowlisted payloads`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(201)
                    .setBody("""{"message":"Task created successfully","task":${WorkspaceFixture.TASK_JSON}}"""),
            )
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody("""{"message":"Task updated successfully","task":${WorkspaceFixture.TASK_JSON}}"""),
            )

            val created =
                fixture.api.createTask(
                    tag = fixture.tag,
                    payload =
                        TaskDraft(
                            title = "New task",
                            description = "Details",
                            priority = Priority.High,
                            categoryId = "cat-1",
                            projectId = "proj-1",
                            startDate = WorkspaceFixture.START,
                            dueDate = WorkspaceFixture.DUE,
                        ).toCreateTaskPayload(),
                ).toDomain()
            val updated =
                fixture.api.updateTask(
                    tag = fixture.tag,
                    id = "task-1",
                    payload = TaskStatus.InProgress.toUpdateTaskPayload(),
                ).toDomain()

            val createRequest = fixture.takeRequest()
            val updateRequest = fixture.takeRequest()
            assertEquals("POST", createRequest.method)
            assertEquals("/api/tasks", createRequest.requestUrl?.encodedPath)
            fixture.assertJsonBody(
                """
                {
                  "title": "New task",
                  "description": "Details",
                  "priority": "High",
                  "categoryId": "cat-1",
                  "projectId": "proj-1",
                  "startDate": "2026-12-31T01:00:00Z",
                  "dueDate": "2026-12-31T02:30:00Z"
                }
                """.trimIndent(),
                createRequest,
            )
            assertEquals("PUT", updateRequest.method)
            assertEquals("/api/tasks/task-1", updateRequest.requestUrl?.encodedPath)
            fixture.assertJsonBody("""{"status":"in-progress"}""", updateRequest)
            assertEquals("TaskId", created.id)
            assertEquals(TaskStatus.InProgress, created.status)
            assertEquals("TaskId", updated.id)
        }

    @Test
    fun `task lifecycle and delete routes use exact methods paths and empty bodies`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            repeat(4) {
                fixture.server.enqueue(
                    MockResponse()
                        .setResponseCode(200)
                        .setBody("""{"message":"ok","task":${WorkspaceFixture.TASK_JSON}}"""),
                )
            }

            fixture.api.start(tag = fixture.tag, id = "task-42")
            fixture.api.finish(tag = fixture.tag, id = "task-42")
            fixture.api.giveUp(tag = fixture.tag, id = "task-42")
            fixture.api.deleteTask(tag = fixture.tag, id = "task-42")

            val startRequest = fixture.takeRequest()
            val finishRequest = fixture.takeRequest()
            val giveUpRequest = fixture.takeRequest()
            val deleteRequest = fixture.takeRequest()
            assertEquals("PUT", startRequest.method)
            assertEquals("/api/tasks/task-42/start", startRequest.requestUrl?.encodedPath)
            assertEquals("PUT", finishRequest.method)
            assertEquals("/api/tasks/task-42/finish", finishRequest.requestUrl?.encodedPath)
            assertEquals("PUT", giveUpRequest.method)
            assertEquals("/api/tasks/task-42/give-up", giveUpRequest.requestUrl?.encodedPath)
            assertEquals("DELETE", deleteRequest.method)
            assertEquals("/api/tasks/task-42", deleteRequest.requestUrl?.encodedPath)
            assertEquals("", startRequest.body.readUtf8())
            assertEquals("", finishRequest.body.readUtf8())
            assertEquals("", giveUpRequest.body.readUtf8())
            assertEquals("", deleteRequest.body.readUtf8())
        }

    @Test
    fun `category and project write routes send allowlisted bodies`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            val body =
                """{"message":"ok","category":${WorkspaceFixture.CATEGORY_JSON},""" +
                    """"project":${WorkspaceFixture.PROJECT_JSON}}"""
            repeat(6) {
                fixture.server.enqueue(MockResponse().setResponseCode(200).setBody(body))
            }

            val categoryDraft = CategoryDraft(name = "Work", description = "Office")
            val projectDraft = ProjectDraft(name = "Launch", description = "Release", color = "#112233")
            val expectedCategory = Category(id = "cat-1", name = "Work", description = "Office")
            val expectedProject =
                Project(
                    id = "proj-1",
                    name = "Launch",
                    description = "Release",
                    color = "#112233",
                    status = ProjectStatus.Completed,
                    summary = ProjectSummary(),
                )
            val api = fixture.api
            val tag = fixture.tag
            assertEquals(
                expectedCategory,
                api.createCategory(tag = tag, payload = categoryDraft.toCreateCategoryPayload()).toDomain(),
            )
            assertEquals(
                expectedCategory,
                api.updateCategory(tag = tag, id = "cat-1", payload = categoryDraft.toUpdateCategoryPayload())
                    .toDomain(),
            )
            api.deleteCategory(tag = tag, id = "cat-1")
            assertEquals(
                expectedProject,
                api.createProject(tag = tag, payload = projectDraft.toCreateProjectPayload()).toDomain(),
            )
            assertEquals(
                expectedProject,
                api.updateProject(
                    tag = tag,
                    id = "proj-1",
                    payload = projectDraft.toUpdateProjectPayload(status = ProjectStatus.Completed),
                ).toDomain(),
            )
            api.deleteProject(tag = tag, id = "proj-1")

            val createCategory = fixture.takeRequest()
            val updateCategory = fixture.takeRequest()
            val deleteCategory = fixture.takeRequest()
            val createProject = fixture.takeRequest()
            val updateProject = fixture.takeRequest()
            val deleteProject = fixture.takeRequest()
            assertEquals("POST", createCategory.method)
            assertEquals("/api/categories", createCategory.requestUrl?.encodedPath)
            fixture.assertJsonBody("""{"name":"Work","description":"Office"}""", createCategory)
            assertEquals("PUT", updateCategory.method)
            assertEquals("/api/categories/cat-1", updateCategory.requestUrl?.encodedPath)
            fixture.assertJsonBody("""{"name":"Work","description":"Office"}""", updateCategory)
            assertEquals("DELETE", deleteCategory.method)
            assertEquals("/api/categories/cat-1", deleteCategory.requestUrl?.encodedPath)
            assertEquals("POST", createProject.method)
            assertEquals("/api/projects", createProject.requestUrl?.encodedPath)
            fixture.assertJsonBody("""{"name":"Launch","description":"Release","color":"#112233"}""", createProject)
            assertEquals("PUT", updateProject.method)
            assertEquals("/api/projects/proj-1", updateProject.requestUrl?.encodedPath)
            fixture.assertJsonBody(
                """{"name":"Launch","description":"Release","color":"#112233","status":"completed"}""",
                updateProject,
            )
            assertEquals("DELETE", deleteProject.method)
            assertEquals("/api/projects/proj-1", deleteProject.requestUrl?.encodedPath)
        }

    @Test
    fun `post keeps single authenticated retry for explicit refreshable 401`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("expired", "refresh-1"))
            val createHits = AtomicInteger(0)
            val refreshHits = AtomicInteger(0)
            fixture.server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when {
                            request.requestUrl?.encodedPath == "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(200)
                                    .setBody(
                                        """{"message":"OK","accessToken":"fresh",""" +
                                            """"refreshToken":"refresh-2","token":"fresh"}""",
                                    )
                            }
                            request.requestUrl?.encodedPath == "/api/tasks" -> {
                                createHits.incrementAndGet()
                                if (request.getHeader("Authorization") == "Bearer fresh") {
                                    MockResponse()
                                        .setResponseCode(201)
                                        .setBody("""{"message":"ok","task":${WorkspaceFixture.TASK_JSON}}""")
                                } else {
                                    MockResponse()
                                        .setResponseCode(401)
                                        .setBody("""{"code":"AUTH_0003","message":"Expired"}""")
                                }
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            val created =
                fixture.api.createTask(
                    tag = fixture.tag,
                    payload = TaskDraft(title = "Retry once").toCreateTaskPayload(),
                ).toDomain()

            assertEquals("TaskId", created.id)
            assertEquals(2, createHits.get())
            assertEquals(1, refreshHits.get())
            assertEquals(AuthTokens("fresh", "refresh-2"), fixture.tokenStore.readTokens())
        }

    @Test
    fun `ambiguous post transport failure is not automatically replayed`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(201)
                    .setBody("""{"message":"ok","task":${WorkspaceFixture.TASK_JSON}}"""),
            )

            var failed = false
            try {
                fixture.api.createTask(
                    tag = fixture.tag,
                    payload = TaskDraft(title = "Ambiguous").toCreateTaskPayload(),
                )
            } catch (_: Exception) {
                failed = true
            }

            assertTrue(failed)
            assertEquals(1, fixture.server.requestCount)
        }
}
