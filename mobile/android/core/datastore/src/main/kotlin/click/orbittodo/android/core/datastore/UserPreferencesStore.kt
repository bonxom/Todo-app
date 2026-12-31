package click.orbittodo.android.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UserPreferences
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Qualifier
import javax.inject.Singleton

@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class UserPrefsDataStore

interface UserPreferencesStore {
    val preferences: Flow<UserPreferences>

    suspend fun setThemeMode(mode: ThemeMode)

    suspend fun setLanguage(language: AppLanguage)
}

@Singleton
class DataStoreUserPreferencesStore
    @Inject
    constructor(
        @UserPrefsDataStore private val dataStore: DataStore<Preferences>,
    ) : UserPreferencesStore {
        override val preferences: Flow<UserPreferences> =
            dataStore.data.map { prefs ->
                UserPreferences(
                    themeMode = parseThemeMode(prefs[THEME_MODE_KEY]),
                    language = parseAppLanguage(prefs[LANGUAGE_KEY]),
                )
            }

        override suspend fun setThemeMode(mode: ThemeMode) {
            dataStore.edit { prefs ->
                prefs[THEME_MODE_KEY] = mode.name
            }
        }

        override suspend fun setLanguage(language: AppLanguage) {
            dataStore.edit { prefs ->
                prefs[LANGUAGE_KEY] = language.name
            }
        }

        private fun parseThemeMode(raw: String?): ThemeMode =
            ThemeMode.entries.firstOrNull { it.name == raw } ?: ThemeMode.SYSTEM

        private fun parseAppLanguage(raw: String?): AppLanguage =
            AppLanguage.entries.firstOrNull { it.name == raw } ?: AppLanguage.SYSTEM

        companion object {
            internal val THEME_MODE_KEY = stringPreferencesKey("theme_mode")
            internal val LANGUAGE_KEY = stringPreferencesKey("language")
        }
    }
