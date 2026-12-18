plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "group.aethon.overdrive"
    compileSdk = 34
    defaultConfig {
        applicationId = "group.aethon.overdrive"
        minSdk = 26; targetSdk = 34
        // Overridable from the command line so the upgrade test can build the next version from the same tree, on the
        // same machine, and therefore with the same signature: -Pvc=56 -Pvn=0.8.43. Nothing else passes these, and a
        // build with no flags is the version in the source.
        versionCode = (project.findProperty("vc") as String?)?.toIntOrNull() ?: 61
        versionName = (project.findProperty("vn") as String?) ?: "0.8.49"
    }
    // The release lane in the public repository names these KEYSTORE_FILE, KEYSTORE_PASSWORD and KEY_ALIAS; this
    // repository's own build.yml names the path KEYSTORE_PATH and hard-codes the alias. Both are read here, because the
    // failure when one name does not match is silent: a null path does not fail the build, it falls back to the debug
    // key and produces an APK that looks like a release and cannot install over anything. The alias defaults to the
    // old key's alias for the same reason.
    val ksPath = System.getenv("KEYSTORE_FILE") ?: System.getenv("KEYSTORE_PATH")
    val ksAlias = System.getenv("KEY_ALIAS") ?: "overdrive"
    signingConfigs {
        if (ksPath != null) create("rel") {
            storeFile = file(ksPath); storePassword = System.getenv("KEYSTORE_PASSWORD")
            // v2 and v3, which is what the artefacts actually carry. This asked for v1 as well until 12 Dec, on the
            // reasoning that an older verifier might read the signature more cleanly; apksigner shows v1 absent from
            // every build this file has produced, because the signing tool does not apply the JAR scheme for a
            // minSdk >= 24 app. The setting stays - it costs nothing and would matter if minSdk ever went down - but
            // the comment now says what the files contain rather than what the line hopes for.
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
            keyAlias = ksAlias; keyPassword = System.getenv("KEYSTORE_PASSWORD")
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

// A screen may not name a colour. Everything a screen paints comes from Theme.kt's palette, because a literal
// in a screen is exactly how the light theme ended up with a black meter track: the colour was chosen against
// one background and then shipped on both. test/palette-only.py reads the screen sources and fails on any
// literal that is not in the palette, with a named allow-list (test/palette-allow.json) and a reason per entry
// for the files that own their own colours, such as the overlay's per-style skins.
//
// It runs before every build rather than in CI alone: a check nobody's build runs is a check that gets
// skipped on the machine where it matters.
val paletteOnly by tasks.registering(Exec::class) {
    group = "verification"
    description = "Fail when an Android screen names a colour instead of reading the palette"
    workingDir = rootProject.projectDir.parentFile
    commandLine("python3", "test/palette-only.py")
}
tasks.named("preBuild") { dependsOn(paletteOnly) }
tasks.named("check") { dependsOn(paletteOnly) }

// The other half of the same idea, for the capture scripts. A script presses a control by id because a label is
// translated into 97 languages and a value-carrying label breaks a text target; so every id a script presses has to
// be on a view, and every place the app draws a destination has to give that view its id. On 11a9412 the ids went on
// two of the four destination builders and not on the bottom bar, which is the one a phone at 360dp opens on, and
// the only thing that noticed was a person looking at a frame filed under the wrong name. This is a text search, so
// it answers in a second, before the build rather than after a four-minute emulator run.
val captureIds by tasks.registering(Exec::class) {
    group = "verification"
    description = "Fail when a capture script presses an id that is on no view, or a destination builder forgets its ids"
    workingDir = rootProject.projectDir.parentFile
    commandLine("python3", "test/capture-ids.py")
}
tasks.named("preBuild") { dependsOn(captureIds) }
tasks.named("check") { dependsOn(captureIds) }

// The other half of the update test: what exists for it must not reach a build a person installs. A cleartext allowance
// in a release build would let the update download be rewritten in transit, and a feed address read from a preference
// lets anything that can write that preference choose where an APK comes from. A text search, so it answers in a second
// and it runs before every build rather than in a workflow somebody has to remember to edit.
val noDebugLeaks by tasks.registering(Exec::class) {
    group = "verification"
    description = "Fail when the debug-only cleartext allowance or the update feed preference escapes into a real build"
    workingDir = rootProject.projectDir.parentFile
    commandLine("python3", "test/no-debug-leaks.py")
}
tasks.named("preBuild") { dependsOn(noDebugLeaks) }
tasks.named("check") { dependsOn(noDebugLeaks) }
