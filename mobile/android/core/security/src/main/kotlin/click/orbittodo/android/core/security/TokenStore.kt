package click.orbittodo.android.core.security

import click.orbittodo.android.core.model.AuthTokens

interface TokenStore {
    suspend fun readTokens(): AuthTokens?

    suspend fun saveTokens(tokens: AuthTokens)

    suspend fun clearTokens()
}
