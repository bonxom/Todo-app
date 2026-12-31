package click.orbittodo.android.core.security

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStoreFile
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.RegistryConfiguration
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class SecurityModule {
    @Binds
    @Singleton
    abstract fun bindTokenStore(impl: EncryptedTokenStore): TokenStore

    companion object {
        private const val AES256_GCM_KEY_TEMPLATE = "AES256_GCM"
        private const val TINK_KEYSET_NAME = "orbit_tink_keyset"
        private const val TINK_PREFS_NAME = "orbit_tink_prefs"
        private const val MASTER_KEY_URI = "android-keystore://orbit_master_key"
        private const val SECURE_TOKENS_STORE_NAME = "orbit_secure_tokens"

        @Provides
        @Singleton
        fun provideAead(
            @ApplicationContext context: Context,
        ): Aead {
            AeadConfig.register()
            return AndroidKeysetManager.Builder()
                .withKeyTemplate(KeyTemplates.get(AES256_GCM_KEY_TEMPLATE))
                .withSharedPref(context, TINK_KEYSET_NAME, TINK_PREFS_NAME)
                .withMasterKeyUri(MASTER_KEY_URI)
                .build()
                .keysetHandle
                .getPrimitive(RegistryConfiguration.get(), Aead::class.java)
        }

        @Provides
        @Singleton
        @SecureTokenDataStore
        fun provideSecureTokenDataStore(
            @ApplicationContext context: Context,
        ): DataStore<Preferences> =
            PreferenceDataStoreFactory.create(
                produceFile = { context.preferencesDataStoreFile(SECURE_TOKENS_STORE_NAME) },
            )
    }
}
