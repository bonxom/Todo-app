package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.datastore.UserPreferencesStore
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UserPreferences
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject
import javax.inject.Singleton

interface UserPreferencesRepository {
    val preferences: Flow<UserPreferences>

    suspend fun setThemeMode(mode: ThemeMode)

    suspend fun setLanguage(language: AppLanguage)
}

@Singleton
class UserPreferencesRepositoryImpl
    @Inject
    constructor(
        private val userPreferencesStore: UserPreferencesStore,
    ) : UserPreferencesRepository {
        override val preferences: Flow<UserPreferences> = userPreferencesStore.preferences

        override suspend fun setThemeMode(mode: ThemeMode) {
            userPreferencesStore.setThemeMode(mode)
        }

        override suspend fun setLanguage(language: AppLanguage) {
            userPreferencesStore.setLanguage(language)
        }
    }
