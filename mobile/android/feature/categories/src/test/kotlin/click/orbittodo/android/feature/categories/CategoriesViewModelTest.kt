package click.orbittodo.android.feature.categories

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CategoriesViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun initialLoadShowsLoadingThenCategories() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(categories = listOf(category("c1", "Work"))).apply {
                    setSnapshotMeta { it.copy(loaded = false, loading = true, syncedAt = null) }
                    onRefreshParents = {
                        gate.await()
                        setSnapshotMeta { it.copy(loaded = true, loading = false, syncedAt = 42L) }
                        AppResult.Success(Unit)
                    }
                }

            val viewModel = CategoriesViewModel(repo, SavedStateHandle())

            val loading = viewModel.uiState.value
            assertTrue(loading.initialLoading)
            assertTrue(loading.categories.isEmpty())
            assertNull(loading.error)
            assertEquals(1, repo.refreshParentsCount)

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            val loaded = viewModel.uiState.value
            assertFalse(loaded.initialLoading)
            assertEquals(listOf("c1"), loaded.categories.map(Category::id))
            assertEquals(42L, loaded.syncedAt)
            assertNull(loaded.error)
        }

    @Test
    fun failedInitialLoadShowsErrorInsteadOfEmptyListAndRetryLoads() =
        runTest {
            val error = OrbitError.Network("Offline")
            val repo =
                FakeWorkspaceRepository(categories = listOf(category("c1", "Work"))).apply {
                    setSnapshotMeta { it.copy(loaded = false, loading = false, syncedAt = null) }
                    refreshParentsError = error
                }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertFalse(failed.initialLoading)
            assertTrue(failed.categories.isEmpty())
            assertEquals(error, failed.error)
            assertNull(failed.syncedAt)

            repo.refreshParentsError = null
            viewModel.onRefresh()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertEquals(listOf("c1"), recovered.categories.map(Category::id))
            assertNull(recovered.error)
            assertNotNull(recovered.syncedAt)
            assertEquals(2, repo.refreshParentsCount)
        }

    @Test
    fun failedRefreshKeepsCachedCategoriesAndReportsStaleError() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(category("c1", "Work"), category("c2", "Home")),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            val syncedAt = viewModel.uiState.value.syncedAt
            assertNotNull(syncedAt)

            repo.setSnapshotMeta { it.copy(stale = true) }
            repo.refreshParentsError = OrbitError.Network("Offline")
            viewModel.onRefresh()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertEquals(listOf("c1", "c2"), failed.categories.map(Category::id))
            assertTrue(failed.stale)
            assertEquals(syncedAt, failed.syncedAt)
            assertEquals(OrbitError.Network("Offline"), failed.error)
            assertFalse(failed.refreshing)
        }

    @Test
    fun linkedCategoryUsesOnlyCategoryQueryAndLoadsSecondPage() =
        runTest {
            val query = TaskQuery(categoryId = "c1")
            val first = task("t1", "c1", "First")
            val second = task("t2", "c1", "Second")
            val other = task("other", "c2", "Other")
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(first, other),
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                ).apply {
                    setQueryHasMore(query, true)
                    onLoadMore = { requested ->
                        assertEquals(query, requested)
                        setTasks(listOf(first, other, second))
                        setQueryHasMore(query, false)
                        AppResult.Success(Unit)
                    }
                }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onCategorySelected("c1")
            advanceUntilIdle()

            val detail = viewModel.uiState.value.detail
            assertNotNull(detail)
            assertEquals("c1", detail?.category?.id)
            assertEquals(listOf("c1"), repo.refreshedCategoryIds)
            assertEquals(listOf(query), repo.refreshedQueries)
            assertEquals(listOf("t1"), detail?.tasks?.map(Task::id))
            assertTrue(detail?.hasMore == true)

            viewModel.onLoadMore()
            advanceUntilIdle()

            val loaded = viewModel.uiState.value.detail
            assertEquals(listOf(query), repo.loadedMoreQueries)
            assertEquals(listOf("t1", "t2"), loaded?.tasks?.map(Task::id))
            assertFalse(loaded?.hasMore == true)
            assertFalse(loaded?.loadingMore == true)
            assertNull(loaded?.loadMoreError)
        }

    @Test
    fun loadMoreFailureKeepsLinkedRowsAndRetryAppendsSecondPage() =
        runTest {
            val query = TaskQuery(categoryId = "c1")
            val first = task("t1", "c1", "First")
            val second = task("t2", "c1", "Second")
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(first),
                    categories = listOf(category("c1", "Work")),
                ).apply {
                    setQueryHasMore(query, true)
                }
            var attempts = 0
            repo.onLoadMore = {
                attempts += 1
                if (attempts == 1) {
                    AppResult.Failure(OrbitError.Network("Offline"))
                } else {
                    repo.setTasks(listOf(first, second))
                    repo.setQueryHasMore(query, false)
                    AppResult.Success(Unit)
                }
            }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()

            viewModel.onLoadMore()
            advanceUntilIdle()

            val failed = viewModel.uiState.value.detail
            assertEquals(listOf("t1"), failed?.tasks?.map(Task::id))
            assertEquals(OrbitError.Network("Offline"), failed?.loadMoreError)
            assertTrue(failed?.hasMore == true)
            assertFalse(failed?.loadingMore == true)

            viewModel.onLoadMore()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value.detail
            assertEquals(listOf("t1", "t2"), recovered?.tasks?.map(Task::id))
            assertNull(recovered?.loadMoreError)
            assertFalse(recovered?.hasMore == true)
            assertEquals(2, attempts)
        }

    @Test
    fun defaultCategoryDetailGuardsEditAndDelete() =
        runTest {
            val default = defaultCategory()
            val repo =
                FakeWorkspaceRepository(categories = listOf(default, category("c1", "Work")))
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onCategorySelected(default.id)
            advanceUntilIdle()

            val detail = viewModel.uiState.value.detail
            assertEquals(default.id, detail?.category?.id)
            assertTrue(detail?.isProtected == true)
            assertFalse(detail?.canEdit == true)
            assertFalse(detail?.canDelete == true)

            viewModel.onEditCategory()
            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertNull(viewModel.uiState.value.editor)
            assertFalse(viewModel.uiState.value.detail?.showDeleteDialog == true)
            assertTrue(repo.parentMutations.isEmpty())
        }

    @Test
    fun deleteCustomCategoryRequiresConfirmationGuardsDoubleSubmitAndReturnsToList() =
        runTest {
            val default = defaultCategory()
            val custom = category("c1", "Work")
            val linked = task("t1", "c1", "Linked task")
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(linked),
                    categories = listOf(default, custom),
                )
            repo.onMutateParent = { change ->
                val result = gate.await()
                if (result is AppResult.Success && change is ParentChange.DeleteCategory) {
                    repo.categoriesState.value =
                        repo.categoriesState.value.filterNot { it.id == change.id }
                    repo.tasksState.value =
                        repo.tasksState.value.map { task ->
                            if (task.categoryId == change.id) task.copy(categoryId = default.id) else task
                        }
                }
                result
            }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.detail?.canDelete == true)

            viewModel.onRequestDelete()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.detail?.showDeleteDialog == true)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onConfirmDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertEquals(1, repo.parentMutations.size)
            assertEquals(ParentChange.DeleteCategory("c1"), repo.parentMutations.single())
            val deleting = viewModel.uiState.value.detail
            assertTrue(deleting?.isDeleting == true)
            assertFalse(deleting?.showDeleteDialog == true)

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            val finished = viewModel.uiState.value
            assertNull(finished.detail)
            assertTrue(finished.categories.none { it.id == "c1" })
            assertEquals(default.id, repo.tasksState.value.single().categoryId)

            viewModel.onLoadMore()
            advanceUntilIdle()
            assertTrue(repo.loadedMoreQueries.isEmpty())
        }

    @Test
    fun deleteFailureKeepsDetailAndErrorAndAllowsRetry() =
        runTest {
            val default = defaultCategory()
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(default, category("c1", "Work")),
                )
            repo.onMutateParent = { AppResult.Failure(OrbitError.Network("Offline")) }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()

            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            val failed = viewModel.uiState.value.detail
            assertEquals(OrbitError.Network("Offline"), failed?.deleteError)
            assertFalse(failed?.isDeleting == true)
            assertFalse(failed?.showDeleteDialog == true)
            assertEquals("c1", failed?.category?.id)
            assertTrue(viewModel.uiState.value.categories.any { it.id == "c1" })

            repo.onMutateParent = null
            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertNull(viewModel.uiState.value.detail)
            assertTrue(viewModel.uiState.value.categories.none { it.id == "c1" })
        }

    @Test
    fun offlineAllowsCachedDetailAndBlocksParentWrites() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", "c1", "Linked task")),
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()

            repo.setOnline(false)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isOnline)
            val detail = state.detail
            assertEquals("c1", detail?.category?.id)
            assertEquals(listOf("t1"), detail?.tasks?.map(Task::id))
            assertFalse(detail?.canEdit == true)
            assertFalse(detail?.canDelete == true)

            viewModel.onEditCategory()
            viewModel.onCreateCategory()
            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertNull(viewModel.uiState.value.editor)
            assertFalse(viewModel.uiState.value.detail?.showDeleteDialog == true)
            assertTrue(repo.parentMutations.isEmpty())

            repo.setOnline(true)
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.detail?.canEdit == true)
        }

    @Test
    fun createCategoryValidatesDraftThenCreatesTrimmedCategory() =
        runTest {
            val repo = FakeWorkspaceRepository(categories = listOf(defaultCategory()))
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onCreateCategory()
            advanceUntilIdle()

            val opened = viewModel.uiState.value.editor
            assertNotNull(opened)
            assertNull(opened?.categoryId)
            assertEquals("", opened?.name)
            assertEquals("", opened?.description)
            assertFalse(opened?.isDirty == true)
            assertTrue(opened?.isOnline == true)

            viewModel.onNameChange("   ")
            viewModel.onSave()
            advanceUntilIdle()

            val blank = viewModel.uiState.value.editor
            assertEquals(R.string.category_name_required, blank?.nameErrorRes)
            assertEquals("   ", blank?.name)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onNameChange("x".repeat(101))
            viewModel.onSave()
            advanceUntilIdle()

            assertEquals(R.string.category_name_too_long, viewModel.uiState.value.editor?.nameErrorRes)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onNameChange("  Work  ")
            assertNull(viewModel.uiState.value.editor?.nameErrorRes)
            viewModel.onDescriptionChange("d".repeat(501))
            viewModel.onSave()
            advanceUntilIdle()

            val descriptionTooLong = viewModel.uiState.value.editor
            assertEquals(R.string.category_description_too_long, descriptionTooLong?.descriptionErrorRes)
            assertNull(descriptionTooLong?.nameErrorRes)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onDescriptionChange("Projects")
            viewModel.onSave()
            advanceUntilIdle()

            val saved = viewModel.uiState.value.editor
            assertTrue(saved?.saved == true)
            assertFalse(saved?.isSaving == true)
            assertFalse(saved?.isDirty == true)
            assertEquals(
                listOf(ParentChange.CreateCategory(CategoryDraft("Work", "Projects"))),
                repo.parentMutations,
            )
            assertTrue(repo.categoriesState.value.any { it.name == "Work" })

            viewModel.onEditorFinished()
            advanceUntilIdle()

            assertNull(viewModel.uiState.value.editor)
            assertTrue(viewModel.uiState.value.categories.any { it.name == "Work" })
        }

    @Test
    fun editCategoryPrefillsExistingValuesAndSavesTrimmedName() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories =
                        listOf(
                            defaultCategory(),
                            category("c1", "Work", "Old description"),
                        ),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()

            viewModel.onEditCategory()
            advanceUntilIdle()

            val opened = viewModel.uiState.value.editor
            assertEquals("c1", opened?.categoryId)
            assertEquals("Work", opened?.name)
            assertEquals("Old description", opened?.description)
            assertFalse(opened?.isDirty == true)

            viewModel.onNameChange("  Personal  ")
            viewModel.onDescriptionChange("New description")
            assertTrue(viewModel.uiState.value.editor?.isDirty == true)
            viewModel.onSave()
            advanceUntilIdle()

            val saved = viewModel.uiState.value.editor
            assertTrue(saved?.saved == true)
            assertFalse(saved?.isDirty == true)
            assertEquals(
                listOf(
                    ParentChange.EditCategory(
                        "c1",
                        CategoryDraft("Personal", "New description"),
                    ),
                ),
                repo.parentMutations,
            )

            viewModel.onEditorFinished()
            advanceUntilIdle()

            val detail = viewModel.uiState.value.detail
            assertEquals("Personal", detail?.category?.name)
            assertEquals("New description", detail?.category?.description)
        }

    @Test
    fun duplicateCreateNameShowsInlineErrorAndKeepsDraftEditable() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCreateCategory()
            advanceUntilIdle()

            viewModel.onNameChange("work")
            viewModel.onDescriptionChange("Draft description")
            viewModel.onSave()
            advanceUntilIdle()

            val failed = viewModel.uiState.value.editor
            assertEquals(R.string.category_name_exists, failed?.nameErrorRes)
            assertNull(failed?.bannerError)
            assertEquals("work", failed?.name)
            assertEquals("Draft description", failed?.description)
            assertTrue(failed?.isDirty == true)
            assertFalse(failed?.saved == true)
            assertEquals(2, repo.categoriesState.value.size)

            viewModel.onNameChange("Personal")
            advanceUntilIdle()
            assertNull(viewModel.uiState.value.editor?.nameErrorRes)

            viewModel.onSave()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.editor?.saved == true)
            assertEquals(3, repo.categoriesState.value.size)
        }

    @Test
    fun duplicateEditNameKeepsDraftAndAllowsRenameRetry() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories =
                        listOf(
                            defaultCategory(),
                            category("c1", "Work"),
                            category("c2", "Home"),
                        ),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            viewModel.onEditCategory()
            advanceUntilIdle()

            viewModel.onNameChange("home")
            viewModel.onSave()
            advanceUntilIdle()

            val failed = viewModel.uiState.value.editor
            assertEquals(R.string.category_name_exists, failed?.nameErrorRes)
            assertEquals("home", failed?.name)
            assertTrue(failed?.isDirty == true)
            assertFalse(failed?.saved == true)
            assertEquals("Work", repo.categoriesState.value.first { it.id == "c1" }.name)

            viewModel.onNameChange("Personal")
            viewModel.onSave()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.editor?.saved == true)
            assertEquals("Personal", repo.categoriesState.value.first { it.id == "c1" }.name)
        }

    @Test
    fun noOpEditDoesNotMutateAndNetworkFailureRetainsDraftForRetry() =
        runTest {
            var attempts = 0
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            repo.onMutateParent = {
                attempts += 1
                if (attempts == 1) {
                    AppResult.Failure(OrbitError.Network("Offline"))
                } else {
                    AppResult.Success(Unit)
                }
            }
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            viewModel.onEditCategory()
            advanceUntilIdle()

            viewModel.onSave()
            advanceUntilIdle()

            assertTrue(repo.parentMutations.isEmpty())
            assertFalse(viewModel.uiState.value.editor?.saved == true)
            assertEquals(0, attempts)

            viewModel.onNameChange("Changed")
            viewModel.onSave()
            advanceUntilIdle()

            val failed = viewModel.uiState.value.editor
            assertEquals(OrbitError.Network("Offline"), failed?.bannerError)
            assertFalse(failed?.saved == true)
            assertFalse(failed?.isSaving == true)
            assertTrue(failed?.isDirty == true)
            assertEquals("Changed", failed?.name)
            assertNull(failed?.nameErrorRes)

            viewModel.onSave()
            advanceUntilIdle()

            val retried = viewModel.uiState.value.editor
            assertTrue(retried?.saved == true)
            assertNull(retried?.bannerError)
            assertEquals(2, repo.parentMutations.size)
        }

    @Test
    fun offlineEditorBlocksSavePreservesDraftAndAllowsSaveWhenOnline() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            viewModel.onEditCategory()
            advanceUntilIdle()
            viewModel.onNameChange("Draft name")

            repo.setOnline(false)
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.editor?.isOnline == true)

            viewModel.onSave()
            advanceUntilIdle()

            val blocked = viewModel.uiState.value.editor
            assertFalse(blocked?.saved == true)
            assertFalse(blocked?.isSaving == true)
            assertEquals("Draft name", blocked?.name)
            assertTrue(blocked?.isDirty == true)
            assertTrue(repo.parentMutations.isEmpty())

            repo.setOnline(true)
            advanceUntilIdle()
            viewModel.onSave()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.editor?.saved == true)
            assertEquals(1, repo.parentMutations.size)
        }

    @Test
    fun nativeBackClosesEditorOrDetailAndPromptsOnlyForDirtyEditor() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                )
            val viewModel = CategoriesViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertFalse(viewModel.onBackRequested())

            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            assertTrue(viewModel.onBackRequested())
            assertNull(viewModel.uiState.value.detail)

            viewModel.onCreateCategory()
            advanceUntilIdle()
            assertTrue(viewModel.onBackRequested())
            assertTrue(viewModel.uiState.value.editor?.closed == true)
            viewModel.onEditorFinished()
            advanceUntilIdle()
            assertNull(viewModel.uiState.value.editor)

            viewModel.onCategorySelected("c1")
            advanceUntilIdle()
            viewModel.onEditCategory()
            advanceUntilIdle()
            viewModel.onNameChange("Dirty name")

            assertTrue(viewModel.onBackRequested())
            val prompted = viewModel.uiState.value.editor
            assertTrue(prompted?.showDiscardDialog == true)
            assertFalse(prompted?.closed == true)
            assertEquals("Dirty name", prompted?.name)

            viewModel.onDismissDiscard()
            advanceUntilIdle()
            val dismissed = viewModel.uiState.value.editor
            assertFalse(dismissed?.showDiscardDialog == true)
            assertTrue(dismissed?.isDirty == true)

            assertTrue(viewModel.onBackRequested())
            viewModel.onConfirmDiscard()
            advanceUntilIdle()

            val discarded = viewModel.uiState.value.editor
            assertTrue(discarded?.closed == true)
            assertFalse(discarded?.isDirty == true)
            assertEquals("Work", discarded?.name)

            viewModel.onEditorFinished()
            advanceUntilIdle()
            assertNull(viewModel.uiState.value.editor)
            assertEquals("c1", viewModel.uiState.value.detail?.category?.id)
        }
}
