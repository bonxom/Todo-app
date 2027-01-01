package click.orbittodo.android.core.ui

import android.content.Context
import android.content.res.Configuration
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.labelRes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Locale

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WorkspaceLabelsTest {
    private val baseContext: Context
        get() = ApplicationProvider.getApplicationContext()

    private fun localizedContext(languageTag: String): Context {
        val locale = Locale.forLanguageTag(languageTag)
        val config = Configuration(baseContext.resources.configuration)
        config.setLocale(locale)
        return baseContext.createConfigurationContext(config)
    }

    private data class ExpectedLabel(
        val english: String,
        val vietnamese: String,
    )

    private fun statusLabels(): Map<TaskStatus, ExpectedLabel> =
        mapOf(
            TaskStatus.Pending to ExpectedLabel("Pending", "Chờ xử lý"),
            TaskStatus.InProgress to ExpectedLabel("In progress", "Đang thực hiện"),
            TaskStatus.Completed to ExpectedLabel("Completed", "Đã hoàn thành"),
            TaskStatus.GivenUp to ExpectedLabel("Given up", "Đã từ bỏ"),
        )

    private fun priorityLabels(): Map<Priority, ExpectedLabel> =
        mapOf(
            Priority.Low to ExpectedLabel("Low", "Thấp"),
            Priority.Medium to ExpectedLabel("Medium", "Trung bình"),
            Priority.High to ExpectedLabel("High", "Cao"),
        )

    @Test
    fun statusLabelsResolveToDistinctAccessibleEnglishAndVietnameseCopy() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")
        val expected = statusLabels()

        assertEquals(TaskStatus.entries.toSet(), expected.keys)

        expected.forEach { (status, label) ->
            val resourceId = status.labelRes()
            assertTrue("Status ${status.name} has no resource", resourceId != 0)
            assertEquals(label.english, enContext.getString(resourceId))
            assertEquals(label.vietnamese, viContext.getString(resourceId))
        }
        assertEquals(
            "Status labels must be distinct",
            expected.size,
            expected.keys.map { it.labelRes() }.toSet().size,
        )
    }

    @Test
    fun priorityLabelsResolveToDistinctAccessibleEnglishAndVietnameseCopy() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")
        val expected = priorityLabels()

        assertEquals(Priority.entries.toSet(), expected.keys)

        expected.forEach { (priority, label) ->
            val resourceId = priority.labelRes()
            assertTrue("Priority ${priority.name} has no resource", resourceId != 0)
            assertEquals(label.english, enContext.getString(resourceId))
            assertEquals(label.vietnamese, viContext.getString(resourceId))
        }
        assertEquals(
            "Priority labels must be distinct",
            expected.size,
            expected.keys.map { it.labelRes() }.toSet().size,
        )
    }

    @Test
    fun statusAndPriorityLabelsDoNotShareResources() {
        val statusResources = TaskStatus.entries.map { it.labelRes() }.toSet()
        val priorityResources = Priority.entries.map { it.labelRes() }.toSet()

        assertTrue("Shared status/priority label resources", (statusResources intersect priorityResources).isEmpty())
    }

    @Test
    fun duplicateCategoryNameErrorIsLocalizedInEnglishAndVietnamese() {
        val error =
            OrbitError.Validation(
                message = "RAW_CATEGORY_DUPLICATE",
                serverCode = OrbitErrorCodes.CATEGORY_NAME_EXISTED,
            )

        assertLocalized(
            error = error,
            englishFragments = listOf("category", "exist"),
            vietnameseFragments = listOf("danh mục", "tồn tại"),
        )
    }

    @Test
    fun duplicateProjectNameErrorIsLocalizedInEnglishAndVietnamese() {
        val error =
            OrbitError.Server(
                httpStatus = 409,
                message = "RAW_PROJECT_DUPLICATE",
                serverCode = OrbitErrorCodes.PROJECT_NAME_EXISTED,
            )

        assertLocalized(
            error = error,
            englishFragments = listOf("project", "exist"),
            vietnameseFragments = listOf("dự án", "tồn tại"),
        )
    }

    @Test
    fun rejectedProjectCompletionErrorsAreLocalizedInEnglishAndVietnamese() {
        val errors =
            listOf(
                OrbitError.Validation(
                    message = "RAW_PROJECT_INCOMPLETE",
                    serverCode = OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                ),
                OrbitError.Server(
                    httpStatus = 422,
                    message = "RAW_PROJECT_INCOMPLETE",
                    serverCode = OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                ),
                OrbitError.Server(
                    httpStatus = 422,
                    message = "RAW_PROJECT_ALREADY_COMPLETED",
                    serverCode = OrbitErrorCodes.PROJECT_ALREADY_COMPLETED,
                ),
            )

        errors.forEach { error ->
            assertLocalized(
                error = error,
                englishFragments = listOf("project", "complet"),
                vietnameseFragments = listOf("dự án", "hoàn thành"),
            )
        }
    }

    @Test
    fun v2WorkspaceSharedStringsResolveInEnglishAndVietnamese() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")

        val expectedEnglish =
            mapOf(
                R.string.workspace_action_start to "Start",
                R.string.workspace_action_finish to "Finish",
                R.string.workspace_action_restore to "Restore",
                R.string.workspace_uncategorized to "Uncategorized",
                R.string.workspace_category_protected to "Protected",
            )

        expectedEnglish.forEach { (resId, english) ->
            val enText = enContext.getString(resId)
            val viText = viContext.getString(resId)
            assertEquals(english, enText)
            assertTrue("Vietnamese copy blank for $english", viText.isNotBlank())
            assertNotEquals("Expected distinct EN/VI copy for $english", enText, viText)
        }

        val enProgress = enContext.getString(R.string.workspace_project_progress, 2, 5)
        val viProgress = viContext.getString(R.string.workspace_project_progress, 2, 5)
        assertTrue(enProgress.contains("2") && enProgress.contains("5"))
        assertTrue(viProgress.contains("2") && viProgress.contains("5"))
        assertNotEquals(enProgress, viProgress)
    }

    private fun assertLocalized(
        error: OrbitError,
        englishFragments: List<String>,
        vietnameseFragments: List<String>,
    ) {
        val enMessage = error.toLocalizedMessage(localizedContext("en"))
        val viMessage = error.toLocalizedMessage(localizedContext("vi"))

        assertTrue("English message blank for $error", enMessage.isNotBlank())
        assertTrue("Vietnamese message blank for $error", viMessage.isNotBlank())
        assertNotEquals("Expected distinct EN/VI copy for $error", enMessage, viMessage)
        assertNotEquals(error.message, enMessage)
        assertNotEquals(error.message, viMessage)

        val enLower = enMessage.lowercase(Locale.ENGLISH)
        val viLower = viMessage.lowercase(Locale.forLanguageTag("vi"))
        englishFragments.forEach { fragment ->
            assertTrue(
                "Expected English copy '$enMessage' to contain '$fragment' for $error",
                enLower.contains(fragment),
            )
        }
        vietnameseFragments.forEach { fragment ->
            assertTrue(
                "Expected Vietnamese copy '$viMessage' to contain '$fragment' for $error",
                viLower.contains(fragment),
            )
        }
    }
}
