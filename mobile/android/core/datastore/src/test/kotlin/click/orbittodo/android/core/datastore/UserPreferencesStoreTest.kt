package click.orbittodo.android.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UserPreferences
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class UserPreferencesStoreTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun `defaults to system theme mode and system language`() =
        runTest {
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { File(tempFolder.newFolder(), "user_prefs_defaults.preferences_pb") },
                )
            val store = DataStoreUserPreferencesStore(dataStore)

            assertEquals(
                UserPreferences(themeMode = ThemeMode.SYSTEM, language = AppLanguage.SYSTEM),
                store.preferences.first(),
            )
        }

    @Test
    fun `updates theme mode and language persistently`() =
        runTest {
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { File(tempFolder.newFolder(), "user_prefs_update.preferences_pb") },
                )
            val store = DataStoreUserPreferencesStore(dataStore)

            store.setThemeMode(ThemeMode.DARK)
            store.setLanguage(AppLanguage.VI)

            assertEquals(
                UserPreferences(themeMode = ThemeMode.DARK, language = AppLanguage.VI),
                store.preferences.first(),
            )
        }

    @Test
    fun `falls back safely to defaults on unknown stored values`() =
        runTest {
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { File(tempFolder.newFolder(), "user_prefs_unknown.preferences_pb") },
                )
            val store = DataStoreUserPreferencesStore(dataStore)

            dataStore.edit { prefs ->
                prefs[DataStoreUserPreferencesStore.THEME_MODE_KEY] = "SOLARIZED_ULTRA"
                prefs[DataStoreUserPreferencesStore.LANGUAGE_KEY] = "KLINGON"
            }

            assertEquals(
                UserPreferences(themeMode = ThemeMode.SYSTEM, language = AppLanguage.SYSTEM),
                store.preferences.first(),
            )
        }
}
