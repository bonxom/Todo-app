package click.orbittodo.android.core.testing

import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserRole

fun sampleUser(role: UserRole = UserRole.USER): User =
    User(
        id = if (role == UserRole.ADMIN) "admin-1" else "user-1",
        email = if (role == UserRole.ADMIN) "admin@orbittodo.click" else "user@orbittodo.click",
        name = if (role == UserRole.ADMIN) "Orbit Admin" else "Orbit User",
        dob = "1995-04-12",
        nationality = "VN",
        role = role,
        avatarUrl = "",
    )

fun sampleAdminUser(): User = sampleUser(role = UserRole.ADMIN)

fun sampleTokens(): AuthTokens =
    AuthTokens(
        accessToken = "sample-access-token",
        refreshToken = "sample-refresh-token",
    )
