package click.orbittodo.android.core.ui.locale

import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import click.orbittodo.android.core.model.AppLanguage

object AppLocaleManager {
    fun apply(language: AppLanguage) {
        val locales =
            when (language) {
                AppLanguage.SYSTEM -> LocaleListCompat.getEmptyLocaleList()
                AppLanguage.EN -> LocaleListCompat.forLanguageTags("en")
                AppLanguage.VI -> LocaleListCompat.forLanguageTags("vi")
            }
        AppCompatDelegate.setApplicationLocales(locales)
    }
}
