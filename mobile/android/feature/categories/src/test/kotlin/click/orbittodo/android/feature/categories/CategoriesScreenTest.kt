package click.orbittodo.android.feature.categories

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CategoriesScreenTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<ComponentActivity>()

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun listHeaderUsesCompactInlineCreateAndSemanticHeading() {
        val repo =
            FakeWorkspaceRepository(
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule
            .onNode(hasText(context.getString(R.string.category_title)) and isHeading())
            .assertIsDisplayed()
        val root = composeRule.onRoot().getUnclippedBoundsInRoot()
        val back = composeRule.onNodeWithTag("category-back").getUnclippedBoundsInRoot()
        val create = composeRule.onNodeWithTag("category-create").getUnclippedBoundsInRoot()

        composeRule.onNodeWithTag("category-create").assertHeightIsAtLeast(48.dp)
        assertTrue(create.right - create.left < (root.right - root.left) * 0.5f)
        assertTrue(create.top.value < back.bottom.value && create.bottom.value > back.top.value)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun protectedDefaultRowShowsLocalizedBadge() {
        val repo =
            FakeWorkspaceRepository(
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-default").assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.category_default_name)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.category_default_badge)).assertIsDisplayed()
        composeRule.onNode(hasTestTag("category-protected"), useUnmergedTree = true).assertIsDisplayed()
    }

    @Test
    @Config(sdk = [34], qualifiers = "w320dp-h260dp")
    fun editorKeepsSaveAndCancelReachableInStickyBar() {
        val repo = FakeWorkspaceRepository(categories = listOf(defaultCategory()))
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-create").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-save").assertIsDisplayed().assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithText(context.getString(R.string.category_cancel))
            .assertIsDisplayed()
    }

    @Test
    fun listShowsDefaultAndCustomAndProtectedDefaultHasNoEditOrDelete() {
        val repo =
            FakeWorkspaceRepository(
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
        composeRule.onNodeWithTag("category-default").assertIsDisplayed()
        composeRule.onNodeWithTag("category-row-c1").assertIsDisplayed()

        composeRule.onNodeWithTag("category-default").performClick()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("category-delete").assertDoesNotExist()
        composeRule.onNodeWithTag("category-edit").assertDoesNotExist()
    }

    @Test
    fun creatingCategoryValidatesDuplicateAndKeepsFailedDraftEditable() {
        val repo =
            FakeWorkspaceRepository(
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-create").performClick()
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()

        composeRule.onNodeWithTag("category-name").performTextInput("work")
        composeRule.onNodeWithTag("category-description").performTextInput("Draft description")
        composeRule.onNodeWithTag("category-save").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule
            .onNodeWithText(context.getString(R.string.category_name_exists))
            .assertIsDisplayed()
        composeRule.onNodeWithTag("category-name").assertTextContains("work")
        composeRule.onNodeWithTag("category-description").assertTextContains("Draft description")
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()
        assertEquals(2, repo.categoriesState.value.size)

        composeRule.onNodeWithTag("category-name").performTextReplacement("Personal")
        composeRule.waitForIdle()
        composeRule
            .onNodeWithText(context.getString(R.string.category_name_exists))
            .assertDoesNotExist()

        composeRule.onNodeWithTag("category-save").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-editor").assertDoesNotExist()
        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
        composeRule.onNodeWithTag("category-row-fake-category-1").assertIsDisplayed()
        assertEquals(3, repo.categoriesState.value.size)
    }

    @Test
    fun creatingCategoryShowsValidationErrorsAndKeepsDraft() {
        val repo = FakeWorkspaceRepository(categories = listOf(defaultCategory()))
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-create").performClick()
        composeRule.onNodeWithTag("category-save").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule
            .onNodeWithText(context.getString(R.string.category_name_required))
            .assertIsDisplayed()
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()
        assertTrue(repo.parentMutations.isEmpty())
    }

    @Test
    fun editingCategoryPrefillsAndDuplicateRetainsDraftUntilRename() {
        val repo =
            FakeWorkspaceRepository(
                categories =
                    listOf(
                        defaultCategory(),
                        category("c1", "Work", "Old description"),
                        category("c2", "Home"),
                    ),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-edit").performClick()
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()
        composeRule.onNodeWithTag("category-name").assertTextContains("Work")
        composeRule.onNodeWithTag("category-description").assertTextContains("Old description")

        composeRule.onNodeWithTag("category-name").performTextReplacement("home")
        composeRule.onNodeWithTag("category-save").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule
            .onNodeWithText(context.getString(R.string.category_name_exists))
            .assertIsDisplayed()
        composeRule.onNodeWithTag("category-name").assertTextContains("home")
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()
        assertEquals("Work", repo.categoriesState.value.first { it.id == "c1" }.name)

        composeRule.onNodeWithTag("category-name").performTextReplacement("Personal")
        composeRule.onNodeWithTag("category-save").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-editor").assertDoesNotExist()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("category-detail-name").assertTextContains("Personal")
    }

    @Test
    fun deletingCustomCategoryRequiresConfirmationAndReturnsToListWithoutDeletingTasks() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "c1", "Linked task")),
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-delete").performClick()
        composeRule.onNodeWithTag("category-delete-confirm").assertIsDisplayed()
        composeRule.onNodeWithTag("category-delete-cancel").performClick()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("category-delete-confirm").assertDoesNotExist()

        composeRule.onNodeWithTag("category-delete").performClick()
        composeRule.onNodeWithTag("category-delete-confirm").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-detail").assertDoesNotExist()
        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
        composeRule.onNodeWithTag("category-row-c1").assertDoesNotExist()
        assertEquals(1, repo.tasksState.value.size)
        assertEquals("t1", repo.tasksState.value.single().id)
        assertEquals(defaultCategory().id, repo.tasksState.value.single().categoryId)
    }

    @Test
    fun linkedTasksLoadMoreOpensTaskAndCreatesTaskPrefilledWithCategory() {
        val query = TaskQuery(categoryId = "c1")
        val first = task("t1", "c1", "First task")
        val second = task("t2", "c1", "Second task")
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(first),
                categories = listOf(defaultCategory(), category("c1", "Work")),
            ).apply {
                setQueryHasMore(query, true)
                onLoadMore = {
                    setTasks(listOf(first, second))
                    setQueryHasMore(query, false)
                    AppResult.Success(Unit)
                }
            }
        var openedTaskId: String? = null
        var createTaskCategoryId: String? = null
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(
            viewModel = viewModel,
            onTask = { openedTaskId = it },
            onCreateTask = { createTaskCategoryId = it },
        )

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        assertEquals(listOf(query), repo.refreshedQueries)

        val taskList = composeRule.onNodeWithTag("category-task-list")
        taskList.performScrollToNode(hasTestTag("category-load-more"))
        composeRule.onNodeWithTag("category-load-more").performClick()
        composeRule.waitForIdle()
        taskList.performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        taskList.performScrollToNode(hasTestTag("task-row-t2"))
        composeRule.onNodeWithTag("task-row-t2").assertIsDisplayed()

        composeRule.onNodeWithTag("task-row-t2").performClick()
        assertEquals("t2", openedTaskId)

        composeRule.onNodeWithTag("category-create-task").performClick()
        assertEquals("c1", createTaskCategoryId)
    }

    @Test
    fun nativeBackAtListCallsOnBack() {
        var backCalls = 0
        val repo = FakeWorkspaceRepository(categories = listOf(defaultCategory()))
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel, onBack = { backCalls += 1 })

        pressBack()

        assertEquals(1, backCalls)
        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
    }

    @Test
    fun nativeBackClosesDetailAndEditorAndDirtyEditorPromptsDiscard() {
        var backCalls = 0
        val repo =
            FakeWorkspaceRepository(
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel, onBack = { backCalls += 1 })

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()

        pressBack()
        composeRule.onNodeWithTag("category-detail").assertDoesNotExist()
        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
        assertEquals(0, backCalls)

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-edit").performClick()
        composeRule.onNodeWithTag("category-name").performTextReplacement("Work changed")
        composeRule.waitForIdle()

        pressBack()
        composeRule.onNodeWithTag("category-discard-dialog").assertIsDisplayed()
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()
        composeRule.onNodeWithTag("category-name").assertTextContains("Work changed")
        assertEquals(0, backCalls)

        composeRule.onNodeWithTag("category-discard-cancel").performClick()
        composeRule.onNodeWithTag("category-discard-dialog").assertDoesNotExist()
        composeRule.onNodeWithTag("category-editor").assertIsDisplayed()

        pressBack()
        composeRule.onNodeWithTag("category-discard-confirm").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-editor").assertDoesNotExist()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        assertEquals(0, backCalls)
    }

    @Test
    fun offlineKeepsCachedCategoriesVisibleDisablesWritesAndExplains() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "c1", "Linked task")),
                categories = listOf(defaultCategory(), category("c1", "Work")),
            )
        repo.setOnline(false)
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("categories-list").assertIsDisplayed()
        composeRule.onNodeWithTag("category-row-c1").assertIsDisplayed()
        composeRule.onNodeWithTag("category-offline").assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(R.string.category_offline_message))
            .assertIsDisplayed()
        composeRule.onNodeWithTag("category-create").assertIsNotEnabled()

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("category-edit").assertIsNotEnabled()
        composeRule.onNodeWithTag("category-delete").assertIsNotEnabled()
        composeRule.onNodeWithTag("category-task-list").performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("category-linked-error").assertDoesNotExist()

        assertTrue(repo.parentMutations.isEmpty())
    }

    @Test
    fun cachedLinkedTasksKeepRefreshFailureWarningAndRetry() {
        val query = TaskQuery(categoryId = "c1")
        val error = OrbitError.Network("Offline")
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "c1", "Linked task")),
                categories = listOf(defaultCategory(), category("c1", "Work")),
            ).apply {
                refreshError = error
            }
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-row-c1").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("category-linked-error").assertIsDisplayed()

        repo.refreshError = null
        composeRule.onNodeWithText(context.getString(R.string.category_retry)).performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("category-linked-error").assertDoesNotExist()
        assertEquals(2, repo.refreshedQueries.count { it == query })
    }

    @Test
    fun initialFailureShowsRetryInsteadOfEmptyListAndRetryRecovers() {
        val error = OrbitError.Network("Offline")
        val repo =
            FakeWorkspaceRepository(categories = listOf(category("c1", "Work"))).apply {
                setSnapshotMeta { it.copy(loaded = false, loading = false, syncedAt = null) }
                refreshParentsError = error
            }
        val viewModel = CategoriesViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("category-error").assertIsDisplayed()
        composeRule.onNodeWithTag("category-empty").assertDoesNotExist()
        composeRule.onNodeWithTag("category-row-c1").assertDoesNotExist()

        repo.refreshParentsError = null
        composeRule.onNodeWithTag("category-retry").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("category-error").assertDoesNotExist()
        composeRule.onNodeWithTag("category-row-c1").assertIsDisplayed()
    }

    private fun setScreen(
        viewModel: CategoriesViewModel,
        onBack: () -> Unit = {},
        onTask: (String) -> Unit = {},
        onCreateTask: (String) -> Unit = {},
    ) {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CategoriesScreen(
                    viewModel = viewModel,
                    onBack = onBack,
                    onTask = onTask,
                    onCreateTask = onCreateTask,
                )
            }
        }
        composeRule.waitForIdle()
    }

    private fun pressBack() {
        composeRule.runOnUiThread {
            composeRule.activity.onBackPressedDispatcher.onBackPressed()
        }
        composeRule.waitForIdle()
    }

    private fun category(
        id: String,
        name: String,
        description: String? = null,
    ): Category = Category(id = id, name = name, description = description)

    private fun defaultCategory(): Category = category("default", "Uncategorized")

    private fun task(
        id: String,
        categoryId: String,
        title: String,
    ): Task = Task(id = id, title = title, categoryId = categoryId)
}
