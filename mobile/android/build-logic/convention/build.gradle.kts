import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    `kotlin-dsl`
}

group = "click.orbittodo.android.buildlogic"

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_17
    }
}

dependencies {
    compileOnly(libs.android.gradlePlugin)
    compileOnly(libs.kotlin.gradlePlugin)
    compileOnly(libs.compose.gradlePlugin)
    compileOnly(libs.ksp.gradlePlugin)
    compileOnly(libs.ktlint.gradlePlugin)
    compileOnly(libs.detekt.gradlePlugin)
}

gradlePlugin {
    plugins {
        register("orbitQuality") {
            id = "orbit.quality"
            implementationClass = "OrbitQualityConventionPlugin"
        }
        register("orbitJvmLibrary") {
            id = "orbit.jvm.library"
            implementationClass = "OrbitJvmLibraryConventionPlugin"
        }
        register("orbitAndroidLibrary") {
            id = "orbit.android.library"
            implementationClass = "OrbitAndroidLibraryConventionPlugin"
        }
        register("orbitAndroidCompose") {
            id = "orbit.android.compose"
            implementationClass = "OrbitAndroidComposeConventionPlugin"
        }
        register("orbitAndroidHilt") {
            id = "orbit.android.hilt"
            implementationClass = "OrbitAndroidHiltConventionPlugin"
        }
        register("orbitAndroidFeature") {
            id = "orbit.android.feature"
            implementationClass = "OrbitAndroidFeatureConventionPlugin"
        }
        register("orbitAndroidApplication") {
            id = "orbit.android.application"
            implementationClass = "OrbitAndroidApplicationConventionPlugin"
        }
    }
}
