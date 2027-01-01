package click.orbittodo.android.feature.categories

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CategoriesViewModelStateTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun restoresSelectedCategoryFromSavedState() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", "c1", "Linked task")),
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            val savedState = SavedStateHandle(mapOf("categoryId" to "c1"))

            val viewModel = CategoriesViewModel(repo, savedState)
            advanceUntilIdle()

            val detail = viewModel.uiState.value.detail
            assertEquals("c1", detail?.category?.id)
            assertEquals(listOf("t1"), detail?.tasks?.map(Task::id))
            assertEquals(listOf(TaskQuery(categoryId = "c1")), repo.refreshedQueries)
        }

    @Test
    fun deleteCategoryNotFoundRefreshesParentsAndClearsVanishedSelection() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                ).apply {
                    onMutateParent = { change ->
                        if (change is ParentChange.DeleteCategory) {
                            setCategories(categoriesState.value.filterNot { it.id == change.id })
                            AppResult.Failure(
                                OrbitError.Server(
                                    httpStatus = 404,
                                    message = "Category not found",
                                    serverCode = OrbitErrorCodes.CATEGORY_NOT_FOUND,
                                ),
                            )
                        } else {
                            AppResult.Success(Unit)
                        }
                    }
                }
            val savedState = SavedStateHandle(mapOf("categoryId" to "c1"))
            val viewModel = CategoriesViewModel(repo, savedState)
            advanceUntilIdle()
            val refreshCount = repo.refreshParentsCount

            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertEquals(refreshCount + 1, repo.refreshParentsCount)
            assertNull(viewModel.uiState.value.detail)
            assertNull(savedState["categoryId"])
            assertTrue(viewModel.uiState.value.categories.none { it.id == "c1" })
        }
}
