package click.orbittodo.android

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.ui.locale.AppLocaleManager
import click.orbittodo.android.navigation.OrbitAppRoot
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : AppCompatActivity() {
    private val mainViewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        val appVersionLabel = "${BuildConfig.VERSION_NAME} (${BuildConfig.FLAVOR_LABEL})"

        setContent {
            val sessionState by mainViewModel.sessionState.collectAsStateWithLifecycle()
            val userPreferences by mainViewModel.userPreferences.collectAsStateWithLifecycle()

            LaunchedEffect(userPreferences.language) {
                AppLocaleManager.apply(userPreferences.language)
            }

            val darkTheme =
                when (userPreferences.themeMode) {
                    ThemeMode.SYSTEM -> isSystemInDarkTheme()
                    ThemeMode.LIGHT -> false
                    ThemeMode.DARK -> true
                }

            OrbitTheme(darkTheme = darkTheme) {
                OrbitAppRoot(
                    sessionState = sessionState,
                    appVersionLabel = appVersionLabel,
                    onRetryBootstrap = mainViewModel::retryBootstrap,
                    onSignOutFromBootstrap = mainViewModel::signOutFromBootstrap,
                )
            }
        }
    }
}
