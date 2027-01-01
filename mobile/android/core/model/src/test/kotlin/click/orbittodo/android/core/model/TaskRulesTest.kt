package click.orbittodo.android.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class TaskRulesTest {
    @Test
    fun `enums expose expected task statuses priorities project statuses and actions`() {
        assertEquals(
            listOf(
                TaskStatus.Pending,
                TaskStatus.InProgress,
                TaskStatus.Completed,
                TaskStatus.GivenUp,
            ),
            TaskStatus.entries,
        )
        assertEquals(
            listOf(Priority.Low, Priority.Medium, Priority.High),
            Priority.entries,
        )
        assertEquals(
            listOf(ProjectStatus.Active, ProjectStatus.Completed),
            ProjectStatus.entries,
        )
        assertEquals(
            listOf(
                TaskAction.Start,
                TaskAction.Finish,
                TaskAction.GiveUp,
                TaskAction.Restore,
            ),
            TaskAction.entries,
        )
    }

    @Test
    fun `task and task draft expose expected defaults and nullable instant timestamps`() {
        val task = Task(id = "task-1", title = "Draft report")
        assertEquals("task-1", task.id)
        assertEquals("Draft report", task.title)
        assertNull(task.description)
        assertEquals(TaskStatus.InProgress, task.status)
        assertEquals(Priority.Medium, task.priority)
        assertNull(task.categoryId)
        assertNull(task.projectId)
        assertNull(task.startDate)
        assertNull(task.dueDate)
        assertNull(task.completedAt)
        assertNull(task.createdAt)
        assertNull(task.updatedAt)

        val createdAt = Instant.parse("2026-12-30T08:00:00Z")
        val updatedAt = Instant.parse("2026-12-31T09:00:00Z")
        val completedAt = Instant.parse("2026-12-31T10:00:00Z")
        val datedTask =
            Task(
                id = "task-2",
                title = "Publish notes",
                description = "Final review",
                status = TaskStatus.Completed,
                priority = Priority.High,
                categoryId = "cat-1",
                projectId = "proj-1",
                startDate = createdAt,
                dueDate = updatedAt,
                completedAt = completedAt,
                createdAt = createdAt,
                updatedAt = updatedAt,
            )
        assertEquals(createdAt, datedTask.startDate)
        assertEquals(updatedAt, datedTask.dueDate)
        assertEquals(completedAt, datedTask.completedAt)
        assertEquals(createdAt, datedTask.createdAt)
        assertEquals(updatedAt, datedTask.updatedAt)

        val draft = TaskDraft(title = "Draft report")
        assertEquals("Draft report", draft.title)
        assertEquals("", draft.description)
        assertEquals(Priority.Medium, draft.priority)
        assertNull(draft.categoryId)
        assertNull(draft.projectId)
        assertNull(draft.startDate)
        assertNull(draft.dueDate)
    }

    @Test
    fun `category project summary and page preserve immutable fields`() {
        val category = Category(id = "cat-1", name = "Work")
        assertEquals("cat-1", category.id)
        assertEquals("Work", category.name)
        assertNull(category.description)
        assertNull(category.createdAt)
        assertNull(category.updatedAt)

        val emptyProject = Project(id = "proj-1", name = "Orbit")
        assertEquals(ProjectStatus.Active, emptyProject.status)
        assertEquals(ProjectSummary(), emptyProject.summary)
        assertFalse(emptyProject.summary.canComplete)
        assertEquals(0, emptyProject.summary.completionRate)

        val mixedSummary =
            ProjectSummary(
                totalTasks = 2,
                finishedTasks = 2,
                pendingTasks = 0,
                inProgressTasks = 0,
                completedTasks = 1,
                givenUpTasks = 1,
                scheduledTasks = 1,
                canComplete = true,
                completionRate = 50,
            )
        assertTrue(mixedSummary.canComplete)
        assertEquals(50, mixedSummary.completionRate)

        val task = Task(id = "task-1", title = "Review")
        val page =
            Page(
                data = listOf(task),
                pageNo = 1,
                pageSize = 20,
                totalCount = 21,
                totalPage = 2,
            )
        assertEquals(listOf(task), page.data)
        assertEquals(1, page.pageNo)
        assertEquals(20, page.pageSize)
        assertEquals(21, page.totalCount)
        assertEquals(2, page.totalPage)
    }

    @Test
    fun `entities reject missing or blank ids`() {
        assertThrows(IllegalArgumentException::class.java) {
            Task(id = "", title = "Missing id")
        }
        assertThrows(IllegalArgumentException::class.java) {
            Task(id = "   ", title = "Blank id")
        }
        assertThrows(IllegalArgumentException::class.java) {
            Category(id = "", name = "Work")
        }
        assertThrows(IllegalArgumentException::class.java) {
            Category(id = "   ", name = "Work")
        }
        assertThrows(IllegalArgumentException::class.java) {
            Project(id = "", name = "Orbit")
        }
        assertThrows(IllegalArgumentException::class.java) {
            Project(id = "   ", name = "Orbit")
        }
    }

    @Test
    fun `allowed actions follow backend task lifecycle rules`() {
        assertEquals(setOf(TaskAction.Start), allowedActions(TaskStatus.Pending))
        assertFalse(TaskAction.GiveUp in allowedActions(TaskStatus.Pending))
        assertEquals(
            setOf(TaskAction.Finish, TaskAction.GiveUp),
            allowedActions(TaskStatus.InProgress),
        )
        assertEquals(setOf(TaskAction.Restore), allowedActions(TaskStatus.Completed))
        assertEquals(setOf(TaskAction.Restore), allowedActions(TaskStatus.GivenUp))
    }

    @Test
    fun `task draft validation enforces title and description limits`() {
        assertEquals(
            setOf(TaskValidationError.TitleBlank),
            validateTaskDraft(TaskDraft(title = "")),
        )
        assertEquals(
            setOf(TaskValidationError.TitleBlank),
            validateTaskDraft(TaskDraft(title = "   ")),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "  a  ")),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(
                TaskDraft(
                    title = " ${"a".repeat(TASK_TITLE_MAX_LENGTH)} ",
                    description = "d".repeat(TASK_DESCRIPTION_MAX_LENGTH),
                ),
            ),
        )
        assertEquals(
            setOf(TaskValidationError.TitleTooLong),
            validateTaskDraft(TaskDraft(title = "a".repeat(TASK_TITLE_MAX_LENGTH + 1))),
        )
        assertEquals(
            setOf(TaskValidationError.DescriptionTooLong),
            validateTaskDraft(
                TaskDraft(
                    title = "Valid title",
                    description = "d".repeat(TASK_DESCRIPTION_MAX_LENGTH + 1),
                ),
            ),
        )
    }

    @Test
    fun `task draft validation handles schedule combinations and legacy inverted records`() {
        val earlier = Instant.parse("2026-12-30T09:00:00Z")
        val later = Instant.parse("2026-12-31T17:00:00Z")

        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "Unscheduled")),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "Due only", dueDate = later)),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "Start only", startDate = earlier)),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "Same instant", startDate = earlier, dueDate = earlier)),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(TaskDraft(title = "Valid range", startDate = earlier, dueDate = later)),
        )
        assertEquals(
            setOf(TaskValidationError.InvertedDateRange),
            validateTaskDraft(TaskDraft(title = "Inverted", startDate = later, dueDate = earlier)),
        )

        val legacyInverted =
            Task(
                id = "legacy-1",
                title = "Legacy task",
                startDate = later,
                dueDate = earlier,
            )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(
                draft =
                    TaskDraft(
                        title = "Legacy task renamed",
                        startDate = later,
                        dueDate = earlier,
                    ),
                before = legacyInverted,
            ),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(
                draft =
                    TaskDraft(
                        title = "Legacy task fixed",
                        startDate = earlier,
                        dueDate = later,
                    ),
                before = legacyInverted,
            ),
        )
        assertEquals(
            setOf(TaskValidationError.InvertedDateRange),
            validateTaskDraft(
                draft =
                    TaskDraft(
                        title = "Still inverted with edited due",
                        startDate = later,
                        dueDate = earlier.plusSeconds(60),
                    ),
                before = legacyInverted,
            ),
        )
    }

    @Test
    fun `task draft validation rejects invalid ids and completed project assignment`() {
        val activeProject = Project(id = "proj-active", name = "Active", status = ProjectStatus.Active)
        val completedProject = Project(id = "proj-done", name = "Done", status = ProjectStatus.Completed)

        assertTrue(canAssignProject(activeProject, currentProjectId = null))
        assertFalse(canAssignProject(completedProject, currentProjectId = null))
        assertFalse(canAssignProject(completedProject, currentProjectId = "proj-active"))
        assertTrue(canAssignProject(completedProject, currentProjectId = "proj-done"))

        assertEquals(
            setOf(TaskValidationError.InvalidCategoryId),
            validateTaskDraft(TaskDraft(title = "Blank cat", categoryId = "   ")),
        )
        assertEquals(
            setOf(TaskValidationError.InvalidProjectId),
            validateTaskDraft(TaskDraft(title = "Blank proj", projectId = "")),
        )
        assertEquals(
            setOf(TaskValidationError.InvalidProjectId),
            validateTaskDraft(
                draft = TaskDraft(title = "Mismatch", projectId = "proj-other"),
                assignedProject = activeProject,
            ),
        )
        assertEquals(
            setOf(TaskValidationError.CompletedProjectAssignment),
            validateTaskDraft(
                draft = TaskDraft(title = "New in completed", projectId = completedProject.id),
                assignedProject = completedProject,
            ),
        )
        assertEquals(
            setOf(TaskValidationError.CompletedProjectAssignment),
            validateTaskDraft(
                draft = TaskDraft(title = "Move to completed", projectId = completedProject.id),
                before = Task(id = "task-1", title = "Move to completed", projectId = activeProject.id),
                assignedProject = completedProject,
            ),
        )
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(
                draft = TaskDraft(title = "Keep existing completed link", projectId = completedProject.id),
                before = Task(id = "task-2", title = "Old title", projectId = completedProject.id),
                assignedProject = completedProject,
            ),
        )
    }

    @Test
    fun `category rules protect exact uncategorized name and enforce field limits`() {
        assertEquals("Uncategorized", DEFAULT_CATEGORY_NAME)
        assertTrue(isProtectedCategory(Category(id = "cat-default", name = "Uncategorized")))
        assertFalse(isProtectedCategory(Category(id = "cat-1", name = "uncategorized")))
        assertFalse(isProtectedCategory(Category(id = "cat-2", name = "UNCATEGORIZED")))
        assertFalse(isProtectedCategory(Category(id = "cat-3", name = " Uncategorized ")))
        assertFalse(isProtectedCategory(Category(id = "cat-4", name = "Chưa phân loại")))
        assertFalse(isProtectedCategory(Category(id = "cat-5", name = "Personal")))

        assertEquals(
            setOf(CategoryValidationError.NameBlank),
            validateCategoryDraft(CategoryDraft(name = "   ")),
        )
        assertEquals(
            emptySet<CategoryValidationError>(),
            validateCategoryDraft(
                CategoryDraft(
                    name = " ${"c".repeat(PARENT_NAME_MAX_LENGTH)} ",
                    description = "d".repeat(PARENT_DESCRIPTION_MAX_LENGTH),
                ),
            ),
        )
        assertEquals(
            setOf(CategoryValidationError.NameTooLong),
            validateCategoryDraft(CategoryDraft(name = "c".repeat(PARENT_NAME_MAX_LENGTH + 1))),
        )
        assertEquals(
            setOf(CategoryValidationError.DescriptionTooLong),
            validateCategoryDraft(
                CategoryDraft(
                    name = "Work",
                    description = "d".repeat(PARENT_DESCRIPTION_MAX_LENGTH + 1),
                ),
            ),
        )
    }

    @Test
    fun `project rules enforce field limits hex color and completion lifecycle`() {
        assertEquals(
            setOf(ProjectValidationError.NameBlank),
            validateProjectDraft(ProjectDraft(name = "")),
        )
        assertEquals(
            setOf(ProjectValidationError.NameTooLong),
            validateProjectDraft(ProjectDraft(name = "p".repeat(PARENT_NAME_MAX_LENGTH + 1))),
        )
        assertEquals(
            setOf(ProjectValidationError.DescriptionTooLong),
            validateProjectDraft(
                ProjectDraft(
                    name = "Orbit",
                    description = "d".repeat(PARENT_DESCRIPTION_MAX_LENGTH + 1),
                ),
            ),
        )
        assertEquals(
            emptySet<ProjectValidationError>(),
            validateProjectDraft(ProjectDraft(name = "Orbit", color = null)),
        )
        assertEquals(
            emptySet<ProjectValidationError>(),
            validateProjectDraft(ProjectDraft(name = "Orbit", color = "#10B981")),
        )
        assertEquals(
            emptySet<ProjectValidationError>(),
            validateProjectDraft(ProjectDraft(name = "Orbit", color = "#a1b2c3")),
        )
        listOf("10B981", "#FFF", "#12345G", "#1234567", "", "   ").forEach { invalidColor ->
            assertEquals(
                setOf(ProjectValidationError.InvalidColor),
                validateProjectDraft(ProjectDraft(name = "Orbit", color = invalidColor)),
            )
        }

        val completableActive =
            Project(
                id = "proj-1",
                name = "Half done half given up",
                status = ProjectStatus.Active,
                summary =
                    ProjectSummary(
                        totalTasks = 2,
                        finishedTasks = 2,
                        completedTasks = 1,
                        givenUpTasks = 1,
                        canComplete = true,
                        completionRate = 50,
                    ),
            )
        val emptyActive =
            Project(
                id = "proj-2",
                name = "Empty",
                status = ProjectStatus.Active,
                summary = ProjectSummary(canComplete = false, completionRate = 0),
            )
        val alreadyCompleted =
            completableActive.copy(
                id = "proj-3",
                status = ProjectStatus.Completed,
            )

        assertTrue(canCompleteProject(completableActive))
        assertFalse(canReopenProject(completableActive))
        assertFalse(canCompleteProject(emptyActive))
        assertFalse(canCompleteProject(alreadyCompleted))
        assertTrue(canReopenProject(alreadyCompleted))
    }

    @Test
    fun `diff task draft returns empty patch when nothing changes`() {
        val start = Instant.parse("2026-12-30T09:00:00Z")
        val due = Instant.parse("2026-12-31T17:00:00Z")
        val before =
            Task(
                id = "task-1",
                title = "Ship M1",
                description = null,
                priority = Priority.High,
                categoryId = "cat-1",
                projectId = "proj-1",
                startDate = start,
                dueDate = due,
            )
        val after =
            TaskDraft(
                title = "  Ship M1  ",
                description = "",
                priority = Priority.High,
                categoryId = "cat-1",
                projectId = "proj-1",
                startDate = start,
                dueDate = due,
            )

        val patch = diffTaskDraft(before, after)
        assertTrue(patch.isEmpty)
        assertEquals(TaskPatch(), patch)
    }

    @Test
    fun `diff task draft distinguishes unchanged set and clear for minimal edits`() {
        val start = Instant.parse("2026-12-30T09:00:00Z")
        val due = Instant.parse("2026-12-31T17:00:00Z")
        val before =
            Task(
                id = "task-1",
                title = "Ship M1",
                description = "Initial notes",
                priority = Priority.Medium,
                categoryId = "cat-1",
                projectId = "proj-1",
                startDate = start,
                dueDate = due,
            )

        val clearPatch =
            diffTaskDraft(
                before = before,
                after =
                    TaskDraft(
                        title = "Ship M1",
                        description = "",
                        priority = Priority.Medium,
                        categoryId = null,
                        projectId = null,
                        startDate = null,
                        dueDate = null,
                    ),
            )
        assertFalse(clearPatch.isEmpty)
        assertEquals(FieldChange.Unchanged, clearPatch.title)
        assertEquals(FieldChange.Clear, clearPatch.description)
        assertEquals(FieldChange.Unchanged, clearPatch.priority)
        assertEquals(FieldChange.Clear, clearPatch.categoryId)
        assertEquals(FieldChange.Clear, clearPatch.projectId)
        assertEquals(FieldChange.Clear, clearPatch.startDate)
        assertEquals(FieldChange.Clear, clearPatch.dueDate)

        val newDue = Instant.parse("2027-01-02T12:00:00Z")
        val setPatch =
            diffTaskDraft(
                before = before,
                after =
                    TaskDraft(
                        title = "  Ship M1 release  ",
                        description = "Initial notes",
                        priority = Priority.High,
                        categoryId = "cat-1",
                        projectId = "proj-2",
                        startDate = start,
                        dueDate = newDue,
                    ),
            )
        assertFalse(setPatch.isEmpty)
        assertEquals(FieldChange.Set("Ship M1 release"), setPatch.title)
        assertEquals(FieldChange.Unchanged, setPatch.description)
        assertEquals(FieldChange.Set(Priority.High), setPatch.priority)
        assertEquals(FieldChange.Unchanged, setPatch.categoryId)
        assertEquals(FieldChange.Set("proj-2"), setPatch.projectId)
        assertEquals(FieldChange.Unchanged, setPatch.startDate)
        assertEquals(FieldChange.Set(newDue), setPatch.dueDate)
    }

    @Test
    fun `task query supports null defaults standalone scope search limit and normalization`() {
        val defaultQuery = TaskQuery()
        assertNull(defaultQuery.search)
        assertNull(defaultQuery.status)
        assertNull(defaultQuery.projectId)
        assertNull(defaultQuery.categoryId)
        assertNull(defaultQuery.window)
        assertNull(defaultQuery.zoneId)

        assertEquals("standalone", STANDALONE_PROJECT_ID)
        assertNotEquals(TaskQuery(projectId = STANDALONE_PROJECT_ID), TaskQuery())
        assertNotEquals(TaskQuery(search = "one"), TaskQuery(search = "two"))

        assertEquals("report", TaskQuery(search = "  report  ").normalized().search)
        assertNull(TaskQuery(search = "   ").normalized().search)

        val maxSearch = "q".repeat(TASK_SEARCH_MAX_LENGTH)
        assertEquals(maxSearch, TaskQuery(search = " $maxSearch ").normalized().search)

        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(search = "q".repeat(TASK_SEARCH_MAX_LENGTH + 1))
        }
    }

    @Test
    fun `task query enforces exclusive category scope and valid identifiers`() {
        val categoryOnly = TaskQuery(categoryId = "cat-1")
        assertEquals("cat-1", categoryOnly.categoryId)

        val window =
            calendarWindow(
                first = LocalDate.of(2026, 12, 1),
                after = LocalDate.of(2027, 1, 1),
                zone = ZoneId.of("Asia/Ho_Chi_Minh"),
            )

        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "cat-1", search = "report")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "cat-1", status = TaskStatus.InProgress)
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "cat-1", projectId = "proj-1")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "cat-1", window = window)
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "cat-1", zoneId = "Asia/Ho_Chi_Minh")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(categoryId = "   ")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(projectId = "")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(projectId = "   ")
        }
        assertThrows(IllegalArgumentException::class.java) {
            TaskQuery(zoneId = "Invalid/Timezone")
        }
    }
}
