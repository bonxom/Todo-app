import io.gitlab.arturbosch.detekt.extensions.DetektExtension
import java.io.File
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.configure
import org.jlleitschuh.gradle.ktlint.KtlintExtension

class OrbitQualityConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) {
        with(target) {
            with(pluginManager) {
                apply("org.jlleitschuh.gradle.ktlint")
                apply("io.gitlab.arturbosch.detekt")
            }

            extensions.configure<KtlintExtension> {
                android.set(
                    pluginManager.hasPlugin("com.android.application") ||
                        pluginManager.hasPlugin("com.android.library"),
                )
                ignoreFailures.set(false)
                filter {
                    exclude("**/generated/**")
                    exclude { element ->
                        element.file.path.contains("${File.separator}generated${File.separator}")
                    }
                }
            }

            extensions.configure<DetektExtension> {
                buildUponDefaultConfig = true
                config.setFrom(rootProject.file("config/detekt/detekt.yml"))
                parallel = true
            }
        }
    }
}
