plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "group.aethon.overdrive"
    compileSdk = 34
    defaultConfig {
        applicationId = "group.aethon.overdrive"
        minSdk = 26; targetSdk = 34
        versionCode = 54; versionName = "0.8.40"
    }
    val ksPath = System.getenv("KEYSTORE_PATH")
    signingConfigs {
        if (ksPath != null) create("rel") {
            storeFile = file(ksPath); storePassword = System.getenv("KEYSTORE_PASSWORD")
            // All three schemes, deliberately: v2 alone leaves older verifiers and some OEM installers reading the
            // signature less cleanly, and a v1 signature costs nothing on a minSdk 26 app. The certificate itself is
            // unchanged: a new key would break updates for everyone already installed.
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
            keyAlias = "overdrive"; keyPassword = System.getenv("KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (ksPath != null) signingConfigs.getByName("rel") else signingConfigs.getByName("debug")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
