# Keep kotlinx.serialization models & companion serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class app.deck.player.data.** { *; }
-keep,includedescriptorclasses class app.deck.player.data.**$$serializer { *; }
-keepclassmembers class app.deck.player.data.** {
    *** Companion;
}
-keepclasseswithmembers class app.deck.player.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Keep BouncyCastle SCrypt
-keep class org.bouncycastle.crypto.generators.SCrypt { *; }
-dontwarn org.bouncycastle.**

# Keep Media3 & Jellyfin FFmpeg decoder JNI entrypoints
-keep class androidx.media3.** { *; }
-keep class org.jellyfin.media3.** { *; }
-dontwarn androidx.media3.**

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
