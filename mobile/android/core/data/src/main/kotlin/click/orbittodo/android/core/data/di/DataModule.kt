package click.orbittodo.android.core.data.di

import click.orbittodo.android.core.data.repository.AndroidWorkspaceConnectivity
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.data.repository.AuthRepositoryImpl
import click.orbittodo.android.core.data.repository.RetrofitWorkspaceRemote
import click.orbittodo.android.core.data.repository.SessionCoordinatorWorkspaceSessions
import click.orbittodo.android.core.data.repository.UserPreferencesRepository
import click.orbittodo.android.core.data.repository.UserPreferencesRepositoryImpl
import click.orbittodo.android.core.data.repository.WorkspaceConnectivity
import click.orbittodo.android.core.data.repository.WorkspaceRemote
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.data.repository.WorkspaceRepositoryImpl
import click.orbittodo.android.core.data.repository.WorkspaceSessions
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.data.session.SessionCoordinatorImpl
import click.orbittodo.android.core.network.auth.SessionEventSink
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class DataModule {
    @Binds
    @Singleton
    abstract fun bindSessionCoordinator(impl: SessionCoordinatorImpl): SessionCoordinator

    @Binds
    @Singleton
    abstract fun bindSessionEventSink(impl: SessionCoordinatorImpl): SessionEventSink

    @Binds
    @Singleton
    abstract fun bindAuthRepository(impl: AuthRepositoryImpl): AuthRepository

    @Binds
    @Singleton
    abstract fun bindUserPreferencesRepository(impl: UserPreferencesRepositoryImpl): UserPreferencesRepository

    @Binds
    @Singleton
    abstract fun bindWorkspaceSessions(impl: SessionCoordinatorWorkspaceSessions): WorkspaceSessions

    @Binds
    @Singleton
    abstract fun bindWorkspaceConnectivity(impl: AndroidWorkspaceConnectivity): WorkspaceConnectivity

    @Binds
    @Singleton
    abstract fun bindWorkspaceRemote(impl: RetrofitWorkspaceRemote): WorkspaceRemote

    @Binds
    @Singleton
    abstract fun bindWorkspaceRepository(impl: WorkspaceRepositoryImpl): WorkspaceRepository
}
