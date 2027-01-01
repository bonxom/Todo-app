package click.orbittodo.android

import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitV2Backdrop
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.ui.locale.AppLocaleManager
import click.orbittodo.android.navigation.OrbitAppRoot
import dagger.hilt.android.AndroidEntryPoint

internal fun resolveDarkTheme(
    themeMode: ThemeMode,
    systemInDarkTheme: Boolean,
): Boolean =
    when (themeMode) {
        ThemeMode.SYSTEM -> systemInDarkTheme
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }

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

            val darkTheme = resolveDarkTheme(userPreferences.themeMode, isSystemInDarkTheme())

            DisposableEffect(darkTheme) {
                enableEdgeToEdge(
                    statusBarStyle =
                        SystemBarStyle.auto(
                            Color.TRANSPARENT,
                            Color.TRANSPARENT,
                        ) { darkTheme },
                    navigationBarStyle =
                        SystemBarStyle.auto(
                            LIGHT_SCRIM,
                            DARK_SCRIM,
                        ) { darkTheme },
                )
                onDispose {}
            }

            OrbitTheme(darkTheme = darkTheme) {
                OrbitV2Backdrop(modifier = Modifier.fillMaxSize()) {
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

    private companion object {
        @Suppress("MagicNumber")
        val LIGHT_SCRIM = Color.argb(0xe6, 0xFF, 0xFF, 0xFF)

        @Suppress("MagicNumber")
        val DARK_SCRIM = Color.argb(0x80, 0x1b, 0x1b, 0x1b)
    }
}
