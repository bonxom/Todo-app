import java.util.Properties

plugins {
    id("orbit.android.application")
    alias(libs.plugins.kotlin.serialization)
}

val localProperties =
    Properties().apply {
        val file = rootProject.file("local.properties")
        if (file.isFile) {
            file.inputStream().use(::load)
        }
    }

fun String.escapeBuildConfigString(): String = replace("\\", "\\\\").replace("\"", "\\\"")

val devApiBaseUrl: String =
    localProperties
        .getProperty("ORBIT_API_BASE_URL")
        ?.takeIf { it.isNotBlank() }
        ?: "http://10.0.2.2:3001"

val prodApiBaseUrl = "https://orbit-todo.click"

android {
    namespace = "click.orbittodo.android"

    defaultConfig {
        applicationId = "click.orbittodo.android"
        versionCode = 1
        versionName = "1.0.0"
    }

    buildFeatures {
        buildConfig = true
    }

    flavorDimensions += "env"

    productFlavors {
        create("dev") {
            dimension = "env"
            applicationIdSuffix = ".dev"
            versionNameSuffix = "-dev"
            buildConfigField("String", "API_BASE_URL", "\"${devApiBaseUrl.escapeBuildConfigString()}\"")
            buildConfigField("Boolean", "IS_DEV", "true")
            buildConfigField("String", "FLAVOR_LABEL", "\"dev\"")
            resValue("string", "app_name", "Orbit Dev")
        }

        create("prod") {
            dimension = "env"
            buildConfigField("String", "API_BASE_URL", "\"${prodApiBaseUrl.escapeBuildConfigString()}\"")
            buildConfigField("Boolean", "IS_DEV", "false")
            buildConfigField("String", "FLAVOR_LABEL", "\"prod\"")
        }
    }
}

dependencies {
    implementation(projects.feature.auth)
    implementation(projects.feature.profile)
    implementation(projects.feature.tasks)
    implementation(projects.feature.calendar)
    implementation(projects.feature.categories)
    implementation(projects.feature.projects)

    implementation(projects.core.ui)
    implementation(projects.core.designsystem)
    implementation(projects.core.data)
    implementation(projects.core.network)
    implementation(projects.core.security)
    implementation(projects.core.datastore)
    implementation(projects.core.database)
    implementation(projects.core.model)
    implementation(projects.core.common)

    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.kotlinx.serialization.json)

    testImplementation(projects.core.testing)
    testImplementation(libs.junit4)
    testImplementation(libs.robolectric)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
