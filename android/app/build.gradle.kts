plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.github.de098.natapdf"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.de098.natapdf"
        minSdk = 29
        targetSdk = 36
        versionCode = 4
        versionName = "0.13"
    }

    // F-Droid firma con su propia clave: aquí no hay firma ni nada personal
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
        }
    }

    // la web es la misma que usa la versión de PC: se empaqueta desde ../web (no se duplica)
    sourceSets {
        getByName("main") {
            assets.srcDirs("../../web")
        }
    }

    // sin bloques de metadatos de dependencias en el APK (compilación reproducible)
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// sin dependencias: ni AndroidX ni nada más (pdf.js va dentro de la web, con su licencia Apache-2.0)
