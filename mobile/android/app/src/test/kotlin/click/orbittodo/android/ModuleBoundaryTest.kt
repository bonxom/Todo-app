package click.orbittodo.android

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ModuleBoundaryTest {
    private val forbiddenCoreTokens =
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

    @Test
    fun featureTasksRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "tasks")
    }

    @Test
    fun featureCalendarRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "calendar")
    }

    @Test
    fun featureCategoriesRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "categories")
    }

    @Test
    fun featureProjectsRespectsModuleBoundaries() {
        assertFeatureBoundaries(moduleName = "projects")
    }

    @Test
    fun everyFeatureDirectoryIsEnumeratedAndRespectsModuleBoundaries() {
        val root = findAndroidRoot()
        val featureDirs =
            File(root, "feature")
                .listFiles()
                ?.filter { it.isDirectory }
                ?.map { it.name }
                ?.sorted()
                .orEmpty()

        assertTrue("Expected feature modules under feature/", featureDirs.isNotEmpty())
        val settings = File(root, "settings.gradle.kts").readText()

        featureDirs.forEach { moduleName ->
            assertTrue(
                "Expected :feature:$moduleName to be registered in settings.gradle.kts",
                settings.contains(":feature:$moduleName"),
            )
            assertFeatureBoundaries(moduleName = moduleName, featureDirs = featureDirs)
        }
    }

    private fun assertFeatureBoundaries(
        moduleName: String,
        forbiddenSiblingToken: String? = null,
        featureDirs: List<String> = emptyList(),
    ) {
        val buildFile = File(findAndroidRoot(), "feature/$moduleName/build.gradle.kts")
        assertTrue("Expected build file at ${buildFile.absolutePath}", buildFile.isFile)
        val content = buildFile.readText()
        val siblingTokens =
            buildSet {
                if (forbiddenSiblingToken != null) {
                    add(forbiddenSiblingToken)
                    add("feature:${forbiddenSiblingToken.substringAfter('.')}")
                }
                featureDirs
                    .filter { it != moduleName }
                    .forEach { sibling ->
                        add("feature.$sibling")
                        add("feature:$sibling")
                    }
            }
        val violations =
            (forbiddenCoreTokens + siblingTokens)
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
