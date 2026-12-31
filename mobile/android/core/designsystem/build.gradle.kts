plugins {
    id("orbit.android.library")
    id("orbit.android.compose")
}

android {
    namespace = "click.orbittodo.android.core.designsystem"
}

dependencies {
    api(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.core.ktx)

    testImplementation(libs.junit4)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
}
