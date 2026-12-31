plugins {
    id("orbit.android.library")
}

android {
    namespace = "click.orbittodo.android.core.testing"
}

dependencies {
    implementation(projects.core.model)
    implementation(projects.core.common)
    implementation(projects.core.security)
    implementation(projects.core.datastore)
    implementation(projects.core.database)
    implementation(projects.core.network)
    implementation(projects.core.data)
    implementation(libs.kotlinx.coroutines.core)

    api(libs.junit4)
    api(libs.kotlinx.coroutines.test)
}
