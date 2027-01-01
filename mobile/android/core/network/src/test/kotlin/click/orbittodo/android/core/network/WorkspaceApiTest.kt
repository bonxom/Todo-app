package click.orbittodo.android.core.network

import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.network.api.tasks
import click.orbittodo.android.core.network.dto.toDomain
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.time.Instant

class WorkspaceApiTest {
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
    fun `tasks query encodes escaped search filters dates and page metadata`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "data": [
                            {
                              "_id": "task-1",
                              "title": "Report",
                              "description": "Q1",
                              "status": "pending",
                              "priority": "High",
                              "categoryId": {"_id": "cat-1", "name": "Work"},
                              "projectId": "proj-1",
                              "startDate": "2026-12-31T01:00:00.000Z",
                              "dueDate": "2026-12-31T02:30:00.000Z",
                              "createdAt": "2026-12-30T00:00:00.000Z",
                              "updatedAt": "2026-12-30T01:00:00.000Z",
                              "userId": {"_id": "owner-1", "email": "private@example.com"},
                              "unknown": true
                            }
                          ],
                          "pageInfo": {"pageNo": 2, "pageSize": 20, "totalCount": 21, "totalPage": 2}
                        }
                        """.trimIndent(),
                    ),
            )

            val page =
                fixture.api.tasks(
                    tag = fixture.tag,
                    pageNo = 2,
                    pageSize = 20,
                    search = "50% + [x] \"quoted\"",
                    status = TaskStatus.Pending,
                    projectId = "standalone",
                    startDate = WorkspaceFixture.START,
                    endDate = WorkspaceFixture.DUE,
                ).toDomain()

            val request = fixture.takeRequest()
            assertEquals("GET", request.method)
            assertEquals("/api/tasks", request.requestUrl?.encodedPath)
            val url = request.requestUrl!!
            assertEquals("50% + [x] \"quoted\"", url.queryParameter("search"))
            assertEquals("pending", url.queryParameter("status"))
            assertEquals("standalone", url.queryParameter("projectId"))
            assertEquals("2026-12-31T01:00:00Z", url.queryParameter("startDate"))
            assertEquals("2026-12-31T02:30:00Z", url.queryParameter("endDate"))
            assertEquals("2", url.queryParameter("pageNo"))
            assertEquals("20", url.queryParameter("pageSize"))
            assertNull(url.queryParameter("categoryId"))
            assertEquals("Bearer token", request.getHeader("Authorization"))

            assertEquals(2, page.pageNo)
            assertEquals(20, page.pageSize)
            assertEquals(21, page.totalCount)
            assertEquals(2, page.totalPage)
            val task = page.data.single()
            assertEquals("task-1", task.id)
            assertEquals(TaskStatus.Pending, task.status)
            assertEquals(Priority.High, task.priority)
            assertEquals("cat-1", task.categoryId)
            assertEquals("proj-1", task.projectId)
            assertEquals(WorkspaceFixture.START, task.startDate)
            assertEquals(WorkspaceFixture.DUE, task.dueDate)
            assertEquals(Instant.parse("2026-12-30T00:00:00Z"), task.createdAt)
            assertEquals(Instant.parse("2026-12-30T01:00:00Z"), task.updatedAt)
        }

    @Test
    fun `tasks query omits absent optional filters`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """{"data":[],"pageInfo":{"pageNo":1,"pageSize":20,"totalCount":0,"totalPage":0}}""",
                    ),
            )

            val page = fixture.api.tasks(tag = fixture.tag, pageNo = 1, pageSize = 20).toDomain()

            val url = fixture.takeRequest().requestUrl!!
            assertEquals("/api/tasks", url.encodedPath)
            assertEquals("1", url.queryParameter("pageNo"))
            assertEquals("20", url.queryParameter("pageSize"))
            assertNull(url.queryParameter("search"))
            assertNull(url.queryParameter("status"))
            assertNull(url.queryParameter("projectId"))
            assertNull(url.queryParameter("categoryId"))
            assertNull(url.queryParameter("startDate"))
            assertNull(url.queryParameter("endDate"))
            assertTrue(page.data.isEmpty())
            assertEquals(0, page.totalCount)
            assertEquals(0, page.totalPage)
        }

    @Test
    fun `tasks query omits date bounds when no due-time window is requested`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """{"data":[],"pageInfo":{"pageNo":1,"pageSize":20,"totalCount":0,"totalPage":0}}""",
                    ),
            )

            fixture.api.tasks(tag = fixture.tag, pageNo = 1, pageSize = 20, search = null, status = null)

            val url = fixture.takeRequest().requestUrl!!
            assertNull(url.queryParameter("startDate"))
            assertNull(url.queryParameter("endDate"))
            assertNull(url.queryParameter("search"))
            assertNull(url.queryParameter("status"))
        }

    @Test
    fun `task detail normalizes scalar and null relationship references`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "_id": "task-scalar",
                          "title": "Scalar refs",
                          "status": "given-up",
                          "priority": "Low",
                          "categoryId": "cat-scalar",
                          "projectId": null,
                          "startDate": null,
                          "dueDate": null
                        }
                        """.trimIndent(),
                    ),
            )

            val task = fixture.api.task(tag = fixture.tag, id = "task-scalar").toDomain()

            assertEquals("task-scalar", task.id)
            assertEquals(TaskStatus.GivenUp, task.status)
            assertEquals("cat-scalar", task.categoryId)
            assertNull(task.projectId)
            assertNull(task.startDate)
            assertNull(task.dueDate)
            assertNull(task.description)
        }

    @Test
    fun `category tasks uses category path with pagination and decodes direct documents`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "data": [
                            {
                              "_id": "task-2",
                              "title": "Direct category task",
                              "description": null,
                              "status": "completed",
                              "priority": "Low",
                              "categoryId": "cat-9",
                              "projectId": null,
                              "startDate": null,
                              "dueDate": null,
                              "completedAt": "2026-12-30T12:00:00.000Z"
                            }
                          ],
                          "pageInfo": {"pageNo": 1, "pageSize": 10, "totalCount": 1, "totalPage": 1}
                        }
                        """.trimIndent(),
                    ),
            )

            val page =
                fixture.api.categoryTasks(
                    tag = fixture.tag,
                    categoryId = "cat-9",
                    pageNo = 1,
                    pageSize = 10,
                ).toDomain()

            val request = fixture.takeRequest()
            assertEquals("/api/tasks/category/cat-9", request.requestUrl?.encodedPath)
            assertEquals("1", request.requestUrl?.queryParameter("pageNo"))
            assertEquals("10", request.requestUrl?.queryParameter("pageSize"))
            val task = page.data.single()
            assertEquals("task-2", task.id)
            assertEquals(TaskStatus.Completed, task.status)
            assertEquals(Priority.Low, task.priority)
            assertNull(task.description)
            assertEquals("cat-9", task.categoryId)
            assertNull(task.projectId)
            assertNull(task.startDate)
            assertNull(task.dueDate)
            assertEquals(Instant.parse("2026-12-30T12:00:00Z"), task.completedAt)
        }

    @Test
    fun `task detail primitive references support populated documents scalar ids and nulls`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "_id": "task-3",
                          "title": "Populated refs",
                          "description": "Text",
                          "status": "in-progress",
                          "priority": "Medium",
                          "categoryId": {"_id": "cat-pop", "name": "Personal"},
                          "projectId": {"_id": "proj-pop", "name": "Home", "summary": {"totalTasks": 99}},
                          "dueDate": null,
                          "extra": {"secret": "never mapped"}
                        }
                        """.trimIndent(),
                    ),
            )

            val task = fixture.api.task(tag = fixture.tag, id = "task-3").toDomain()

            assertEquals("/api/tasks/task-3", fixture.takeRequest().requestUrl?.encodedPath)
            assertEquals("task-3", task.id)
            assertEquals("cat-pop", task.categoryId)
            assertEquals("proj-pop", task.projectId)
            assertNull(task.dueDate)
            assertNull(task.startDate)
        }

    @Test
    fun `categories decode array and document responses including null optional fields`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        [
                          {"_id": "cat-1", "name": "Uncategorized", "description": null, "userId": "user-1"},
                          {"_id": "cat-2", "name": "Work", "description": "Office"}
                        ]
                        """.trimIndent(),
                    ),
            )
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody("""{"_id":"cat-2","name":"Work","description":"Office","unknown":true}"""),
            )

            val categories = fixture.api.categories(tag = fixture.tag).toDomain()
            val category = fixture.api.category(tag = fixture.tag, id = "cat-2").toDomain()

            assertEquals("/api/categories", fixture.takeRequest().requestUrl?.encodedPath)
            assertEquals("/api/categories/cat-2", fixture.takeRequest().requestUrl?.encodedPath)
            assertEquals(
                listOf(
                    Category(id = "cat-1", name = "Uncategorized", description = null),
                    Category(id = "cat-2", name = "Work", description = "Office"),
                ),
                categories,
            )
            assertEquals(Category(id = "cat-2", name = "Work", description = "Office"), category)
        }

    @Test
    fun `projects decode summary and document responses with defaults`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("token", "refresh"))
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        [
                          {
                            "_id": "proj-1",
                            "name": "Launch",
                            "description": null,
                            "color": "#112233",
                            "status": "active",
                            "summary": {
                              "totalTasks": 4,
                              "finishedTasks": 2,
                              "pendingTasks": 1,
                              "inProgressTasks": 1,
                              "completedTasks": 2,
                              "givenUpTasks": 0,
                              "scheduledTasks": 3,
                              "canComplete": false,
                              "completionRate": 50
                            }
                          }
                        ]
                        """.trimIndent(),
                    ),
            )
            fixture.server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "_id": "proj-2",
                          "name": "Done",
                          "color": "#AABBCC",
                          "status": "completed",
                          "summary": {
                            "totalTasks": 1,
                            "finishedTasks": 1,
                            "pendingTasks": 0,
                            "inProgressTasks": 0,
                            "completedTasks": 1,
                            "givenUpTasks": 0,
                            "scheduledTasks": 1,
                            "canComplete": true,
                            "completionRate": 100
                          }
                        }
                        """.trimIndent(),
                    ),
            )

            val projects = fixture.api.projects(tag = fixture.tag).toDomain()
            val project = fixture.api.project(tag = fixture.tag, id = "proj-2").toDomain()

            assertEquals("/api/projects", fixture.takeRequest().requestUrl?.encodedPath)
            assertEquals("/api/projects/proj-2", fixture.takeRequest().requestUrl?.encodedPath)
            val first = projects.single()
            assertEquals("proj-1", first.id)
            assertEquals(ProjectStatus.Active, first.status)
            assertEquals(4, first.summary.totalTasks)
            assertEquals(2, first.summary.finishedTasks)
            assertEquals(1, first.summary.pendingTasks)
            assertEquals(1, first.summary.inProgressTasks)
            assertEquals(2, first.summary.completedTasks)
            assertEquals(0, first.summary.givenUpTasks)
            assertEquals(3, first.summary.scheduledTasks)
            assertEquals(50, first.summary.completionRate)
            assertFalse(first.summary.canComplete)
            val second = project
            assertEquals(ProjectStatus.Completed, second.status)
            assertTrue(second.summary.canComplete)
            assertEquals(100, second.summary.completionRate)
        }

    @Test
    fun `stale pre-tagged request does not use a newer session`() =
        runBlocking {
            fixture.tokenStore.saveTokens(AuthTokens("session1-token", "session1-refresh"))
            val seenAuthHeaders = mutableListOf<String?>()
            fixture.server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse {
                        seenAuthHeaders += request.getHeader("Authorization")
                        return MockResponse()
                            .setResponseCode(200)
                            .setBody(
                                """{"data":[],"pageInfo":{"pageNo":1,"pageSize":20,"totalCount":0,"totalPage":0}}""",
                            )
                    }
                }

            fixture.sessionSink.setRevision(2L)
            fixture.tokenStore.saveTokens(AuthTokens("session2-token", "session2-refresh"))

            try {
                fixture.api.tasks(tag = fixture.tag, pageNo = 1, pageSize = 20)
                fail("Expected a stale tagged request to be rejected before transport")
            } catch (_: Exception) {
                // Expected.
            }

            assertTrue(seenAuthHeaders.isEmpty())
            assertEquals(AuthTokens("session2-token", "session2-refresh"), fixture.tokenStore.readTokens())
        }
}
