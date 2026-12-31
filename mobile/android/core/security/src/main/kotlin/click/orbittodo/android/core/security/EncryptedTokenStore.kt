package click.orbittodo.android.core.security

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import click.orbittodo.android.core.model.AuthTokens
import com.google.crypto.tink.Aead
import kotlinx.coroutines.flow.first
import java.security.GeneralSecurityException
import java.util.Base64
import javax.inject.Inject
import javax.inject.Qualifier
import javax.inject.Singleton

@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class SecureTokenDataStore

@Singleton
class EncryptedTokenStore
    @Inject
    constructor(
        @SecureTokenDataStore private val dataStore: DataStore<Preferences>,
        private val aead: Aead,
    ) : TokenStore {
        override suspend fun readTokens(): AuthTokens? {
            val preferences = dataStore.data.first()
            val encryptedAccess = preferences[ACCESS_TOKEN_KEY]
            val encryptedRefresh = preferences[REFRESH_TOKEN_KEY]
            if (encryptedAccess.isNullOrBlank() || encryptedRefresh.isNullOrBlank()) {
                return null
            }

            return try {
                AuthTokens(
                    accessToken = decrypt(encryptedAccess),
                    refreshToken = decrypt(encryptedRefresh),
                )
            } catch (_: GeneralSecurityException) {
                clearTokens()
                null
            } catch (_: IllegalArgumentException) {
                clearTokens()
                null
            }
        }

        override suspend fun saveTokens(tokens: AuthTokens) {
            val encryptedAccess = encrypt(tokens.accessToken)
            val encryptedRefresh = encrypt(tokens.refreshToken)
            dataStore.edit { preferences ->
                preferences[ACCESS_TOKEN_KEY] = encryptedAccess
                preferences[REFRESH_TOKEN_KEY] = encryptedRefresh
            }
        }

        override suspend fun clearTokens() {
            dataStore.edit { preferences ->
                preferences.remove(ACCESS_TOKEN_KEY)
                preferences.remove(REFRESH_TOKEN_KEY)
            }
        }

        private fun encrypt(plaintext: String): String {
            val ciphertext =
                aead.encrypt(
                    plaintext.toByteArray(Charsets.UTF_8),
                    ASSOCIATED_DATA,
                )
            return Base64.getEncoder().encodeToString(ciphertext)
        }

        private fun decrypt(encodedCiphertext: String): String {
            val ciphertext = Base64.getDecoder().decode(encodedCiphertext)
            val plaintext = aead.decrypt(ciphertext, ASSOCIATED_DATA)
            return plaintext.toString(Charsets.UTF_8)
        }

        companion object {
            internal val ACCESS_TOKEN_KEY = stringPreferencesKey("encrypted_access_token")
            internal val REFRESH_TOKEN_KEY = stringPreferencesKey("encrypted_refresh_token")
            private val ASSOCIATED_DATA = "orbit:auth:tokens:v1".toByteArray(Charsets.UTF_8)
        }
    }
