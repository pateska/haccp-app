import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signing data stays out of the repository, see README.
val signing = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

// The address of your Zentrale. Set it in android/haccp.properties (zentraleUrl=https://…, not in git)
// or with -Phaccp.zentraleUrl=…; the placeholder below only builds.
val haccpLocal = Properties().apply {
    val file = rootProject.file("haccp.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val zentraleUrl: String = providers.gradleProperty("haccp.zentraleUrl").orNull
    ?: haccpLocal.getProperty("zentraleUrl")
    ?: "https://haccp.example.com"

android {
    namespace = "org.haccplabels.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "org.haccplabels.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 7
        versionName = "2.4"
        // The Zentrale: pairing, products and settings, copies of the records.
        buildConfigField("String", "ZENTRALE_URL", "\"$zentraleUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/web"))

    signingConfigs {
        if (signing.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        // Installs next to the signed app, with its own data.
        // -Phaccp.zentraleUrl=http://10.0.2.2:3199 points it at a test Zentrale on this computer.
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
            if (signing.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    // FileProvider: hands a downloaded update to the system installer.
    implementation("androidx.core:core:1.15.0")
    // Sunmi's SDK for external printers (NT32x label printer over USB, network, Bluetooth).
    implementation("com.sunmi:external-printerlibrary2:1.0.16")
    // Exchange with the Zentrale in the background, also when the app is closed.
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}

// The web interface ships inside the APK. It comes from this repository, one level up (android/ is a
// folder of the web repo); -Phaccp.webDir=/other/folder points elsewhere.
val webDir = rootProject.file(providers.gradleProperty("haccp.webDir").getOrElse(".."))
val syncWeb by tasks.registering(Sync::class) {
    from(webDir.resolve("public")) { exclude("download/**") }
    from(webDir.resolve("core.js"))
    exclude("**/.DS_Store")
    into(layout.buildDirectory.dir("generated/web"))
    doFirst { check(webDir.resolve("public/index.html").exists()) { "Web app not found in $webDir" } }
}
tasks.named("preBuild") { dependsOn(syncWeb) }
