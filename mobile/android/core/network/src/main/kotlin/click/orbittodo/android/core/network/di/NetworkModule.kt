package click.orbittodo.android.core.network.di

import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.api.WorkspaceApi
import click.orbittodo.android.core.network.auth.AuthInterceptor
import click.orbittodo.android.core.network.auth.TokenRefreshAuthenticator
import click.orbittodo.android.core.network.dto.OrbitJson
import click.orbittodo.android.core.network.logging.SensitiveLogRedactor
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {
    private const val DEFAULT_TIMEOUT_SECONDS = 30L
    private const val SSE_READ_TIMEOUT_SECONDS = 0L
    private const val JSON_MEDIA_TYPE = "application/json"
    private const val MAX_IDLE_CONNECTIONS = 5
    private const val KEEP_ALIVE_DURATION_SECONDS = 3L

    @Provides
    @Singleton
    fun provideJson(): Json = OrbitJson

    @Provides
    @Singleton
    fun provideSensitiveLogRedactor(
        @IsDevBuild isDevBuild: Boolean,
    ): SensitiveLogRedactor = SensitiveLogRedactor(isDevBuild = isDevBuild)

    @Provides
    @Singleton
    @PublicClient
    fun providePublicOkHttpClient(sensitiveLogRedactor: SensitiveLogRedactor): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .addInterceptor(sensitiveLogRedactor)
            .build()

    @Provides
    @Singleton
    @AuthenticatedClient
    fun provideAuthenticatedOkHttpClient(
        authInterceptor: AuthInterceptor,
        tokenRefreshAuthenticator: TokenRefreshAuthenticator,
        sensitiveLogRedactor: SensitiveLogRedactor,
    ): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .connectionPool(
                ConnectionPool(
                    MAX_IDLE_CONNECTIONS,
                    KEEP_ALIVE_DURATION_SECONDS,
                    TimeUnit.SECONDS,
                ),
            )
            .retryOnConnectionFailure(false)
            .addInterceptor(authInterceptor)
            .addInterceptor(sensitiveLogRedactor)
            .authenticator(tokenRefreshAuthenticator)
            .build()

    @Provides
    @Singleton
    @SseClient
    fun provideSseOkHttpClient(
        authInterceptor: AuthInterceptor,
        tokenRefreshAuthenticator: TokenRefreshAuthenticator,
        sensitiveLogRedactor: SensitiveLogRedactor,
    ): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(SSE_READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(DEFAULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .addInterceptor(authInterceptor)
            .addInterceptor(sensitiveLogRedactor)
            .authenticator(tokenRefreshAuthenticator)
            .build()

    @Provides
    @Singleton
    fun providePublicAuthApi(
        @ApiBaseUrl apiBaseUrl: String,
        @PublicClient publicClient: OkHttpClient,
        json: Json,
    ): PublicAuthApi =
        Retrofit.Builder()
            .baseUrl(normalizeBaseUrl(apiBaseUrl))
            .client(publicClient)
            .addConverterFactory(json.asConverterFactory(JSON_MEDIA_TYPE.toMediaType()))
            .build()
            .create(PublicAuthApi::class.java)

    @Provides
    @Singleton
    fun provideAuthenticatedAuthApi(
        @ApiBaseUrl apiBaseUrl: String,
        @AuthenticatedClient authenticatedClient: OkHttpClient,
        json: Json,
    ): AuthenticatedAuthApi =
        Retrofit.Builder()
            .baseUrl(normalizeBaseUrl(apiBaseUrl))
            .client(authenticatedClient)
            .addConverterFactory(json.asConverterFactory(JSON_MEDIA_TYPE.toMediaType()))
            .build()
            .create(AuthenticatedAuthApi::class.java)

    @Provides
    @Singleton
    fun provideWorkspaceApi(
        @ApiBaseUrl apiBaseUrl: String,
        @AuthenticatedClient authenticatedClient: OkHttpClient,
        json: Json,
    ): WorkspaceApi =
        Retrofit.Builder()
            .baseUrl(normalizeBaseUrl(apiBaseUrl))
            .client(authenticatedClient)
            .addConverterFactory(json.asConverterFactory(JSON_MEDIA_TYPE.toMediaType()))
            .build()
            .create(WorkspaceApi::class.java)

    private fun normalizeBaseUrl(baseUrl: String): String = if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/"
}
