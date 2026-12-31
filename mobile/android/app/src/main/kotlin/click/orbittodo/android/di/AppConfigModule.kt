package click.orbittodo.android.di

import click.orbittodo.android.BuildConfig
import click.orbittodo.android.core.network.di.ApiBaseUrl
import click.orbittodo.android.core.network.di.IsDevBuild
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
object AppConfigModule {
    @Provides
    @ApiBaseUrl
    fun provideApiBaseUrl(): String = BuildConfig.API_BASE_URL

    @Provides
    @IsDevBuild
    fun provideIsDevBuild(): Boolean = BuildConfig.IS_DEV
}
