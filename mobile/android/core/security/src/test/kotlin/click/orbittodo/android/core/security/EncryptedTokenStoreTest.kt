package click.orbittodo.android.core.security

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import click.orbittodo.android.core.model.AuthTokens
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.KeysetHandle
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.aead.AeadConfig
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.BeforeClass
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class EncryptedTokenStoreTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    companion object {
        @JvmStatic
        @BeforeClass
        fun registerTink() {
            AeadConfig.register()
        }
    }

    private fun createAead(): Aead =
        KeysetHandle
            .generateNew(KeyTemplates.get("AES256_GCM"))
            .getPrimitive(RegistryConfiguration.get(), Aead::class.java)

    @Test
    fun `saveTokens encrypts raw file bytes and readTokens decrypts exact AuthTokens`() =
        runTest {
            val dataStoreFile = File(tempFolder.newFolder(), "secure_tokens.preferences_pb")
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { dataStoreFile },
                )
            val store = EncryptedTokenStore(dataStore = dataStore, aead = createAead())
            val expected =
                AuthTokens(
                    accessToken = "orbit-access-token-secret-12345",
                    refreshToken = "orbit-refresh-token-secret-67890",
                )

            store.saveTokens(expected)

            val rawContent = dataStoreFile.readBytes().toString(Charsets.ISO_8859_1)
            assertFalse(rawContent.contains(expected.accessToken))
            assertFalse(rawContent.contains(expected.refreshToken))
            assertEquals(expected, store.readTokens())
        }

    @Test
    fun `clearTokens removes stored tokens so readTokens returns null`() =
        runTest {
            val dataStoreFile = File(tempFolder.newFolder(), "secure_tokens_clear.preferences_pb")
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { dataStoreFile },
                )
            val store = EncryptedTokenStore(dataStore = dataStore, aead = createAead())

            store.saveTokens(
                AuthTokens(
                    accessToken = "access-to-clear",
                    refreshToken = "refresh-to-clear",
                ),
            )
            store.clearTokens()

            assertNull(store.readTokens())
        }

    @Test
    fun `readTokens clears corrupted ciphertext and returns null without crashing`() =
        runTest {
            val dataStoreFile = File(tempFolder.newFolder(), "secure_tokens_corrupt.preferences_pb")
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { dataStoreFile },
                )
            val store = EncryptedTokenStore(dataStore = dataStore, aead = createAead())

            dataStore.edit { prefs ->
                prefs[EncryptedTokenStore.ACCESS_TOKEN_KEY] = "!!!not-valid-base64-or-ciphertext!!!"
                prefs[EncryptedTokenStore.REFRESH_TOKEN_KEY] = "corrupted-refresh-payload"
            }

            assertNull(store.readTokens())

            val remainingPrefs = dataStore.data.first()
            assertNull(remainingPrefs[EncryptedTokenStore.ACCESS_TOKEN_KEY])
            assertNull(remainingPrefs[EncryptedTokenStore.REFRESH_TOKEN_KEY])
        }

    @Test
    fun `readTokens clears undecryptable ciphertext from wrong key and returns null`() =
        runTest {
            val dataStoreFile = File(tempFolder.newFolder(), "secure_tokens_wrong_key.preferences_pb")
            val dataStore: DataStore<Preferences> =
                PreferenceDataStoreFactory.create(
                    scope = backgroundScope,
                    produceFile = { dataStoreFile },
                )
            val writerStore = EncryptedTokenStore(dataStore = dataStore, aead = createAead())
            val readerStore = EncryptedTokenStore(dataStore = dataStore, aead = createAead())

            writerStore.saveTokens(
                AuthTokens(
                    accessToken = "access-with-old-key",
                    refreshToken = "refresh-with-old-key",
                ),
            )

            assertNull(readerStore.readTokens())

            val remainingPrefs = dataStore.data.first()
            assertNull(remainingPrefs[EncryptedTokenStore.ACCESS_TOKEN_KEY])
            assertNull(remainingPrefs[EncryptedTokenStore.REFRESH_TOKEN_KEY])
        }
}
