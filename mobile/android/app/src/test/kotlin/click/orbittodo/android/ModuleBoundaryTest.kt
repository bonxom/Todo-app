package click.orbittodo.android

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ModuleBoundaryTest {
    private val forbiddenTokens =
        listOf(
            "core.network",
            "core:network",
            "core.database",
            "core:database",
            "core.security",
            "core:security",
            "core.datastore",
            "core:datastore",
        )

    @Test
    fun featureAuthRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "auth", forbiddenSiblingToken = "feature.profile")
    }

    @Test
    fun featureProfileRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "profile", forbiddenSiblingToken = "feature.auth")
    }

    private fun assertFeatureBoundaries(
        moduleName: String,
        forbiddenSiblingToken: String,
    ) {
        val buildFile = File(findAndroidRoot(), "feature/$moduleName/build.gradle.kts")
        assertTrue("Expected build file at ${buildFile.absolutePath}", buildFile.isFile)
        val content = buildFile.readText()
        val violations =
            (forbiddenTokens + forbiddenSiblingToken + "feature:${forbiddenSiblingToken.substringAfter('.')}")
                .filter { token -> content.contains(token) }

        assertTrue(
            "Module :feature:$moduleName violated dependency boundaries: $violations",
            violations.isEmpty(),
        )
    }

    private fun findAndroidRoot(): File {
        var dir: File? = File(System.getProperty("user.dir").orEmpty()).absoluteFile
        while (dir != null) {
            if (File(dir, "settings.gradle.kts").isFile && File(dir, "feature").isDirectory) {
                return dir
            }
            dir = dir.parentFile
        }
        error("Could not locate Android project root from ${System.getProperty("user.dir")}")
    }
}
